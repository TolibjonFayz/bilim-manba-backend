import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { periodStart, QuizPointsService } from '../quiz/quiz-points.service';
import { AdminAlertService } from './admin-alert.service';
import { TelegramService } from './telegram.service';

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
// Dushanba ertalab — yangi hafta boshlanishi bilan
const POST_HOUR = 10;
const BOOT_DELAY_MS = 3 * 60 * 1000;

const K = {
  enabled: 'champion_weekly', // 'off' — o'chirilgan
  last: 'champion_last', // e'lon qilingan hafta (dushanba sanasi)
  lastResult: 'champion_last_result',
};

const MONTHS = [
  'yanvar',
  'fevral',
  'mart',
  'aprel',
  'may',
  'iyun',
  'iyul',
  'avgust',
  'sentabr',
  'oktabr',
  'noyabr',
  'dekabr',
];
const MEDALS = ['🥇', '🥈', '🥉'];

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Toshkent kun-oy: "23-noyabr" */
const dayLabel = (utc: Date) => {
  const l = new Date(utc.getTime() + TASHKENT_OFFSET_MS);
  return `${l.getUTCDate()}-${MONTHS[l.getUTCMonth()]}`;
};

/** "23–29-noyabr" yoki "30-noyabr – 6-dekabr" (to — oxirgi kun, kiritilgan) */
export function weekRangeLabel(from: Date, toExclusive: Date) {
  const a = new Date(from.getTime() + TASHKENT_OFFSET_MS);
  const b = new Date(toExclusive.getTime() - DAY_MS + TASHKENT_OFFSET_MS);
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()}–${b.getUTCDate()}-${MONTHS[b.getUTCMonth()]}`
    : `${dayLabel(from)} – ${dayLabel(new Date(toExclusive.getTime() - DAY_MS))}`;
}

/** O'tgan hafta: [o'tgan dushanba 00:00, shu dushanba 00:00) Toshkent vaqti */
export function lastWeek(now = new Date()) {
  const to = periodStart('week', now)!;
  return { from: new Date(to.getTime() - 7 * DAY_MS), to };
}

type Top = Awaited<ReturnType<QuizPointsService['topBetween']>>;

/**
 * "🏆 Haftaning bilimdoni": har dushanba 10:00 (Toshkent) o'tgan haftaning
 * test reytingidagi TOP-3 kanalga e'lon qilinadi. Qatnashchi bo'lmasa —
 * e'lon qilinmaydi (bo'sh post kanalni buzmasin). Server o'chib qolsa —
 * seshanba kuni ham yetkaziladi. Har hafta bir marta.
 */
@Injectable()
export class WeeklyChampionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WeeklyChampionService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly telegram: TelegramService,
    private readonly points: QuizPointsService,
    private readonly alerts: AdminAlertService,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  onModuleInit() {
    this.timer = setTimeout(() => void this.loop(), BOOT_DELAY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  private async loop() {
    try {
      await this.runIfDue();
    } catch (err: any) {
      this.logger.warn(`Haftaning bilimdoni: ${err?.message}`);
    }
    this.timer = setTimeout(() => void this.loop(), HOUR_MS);
    this.timer.unref();
  }

  // ---------- app_settings ----------

  private async get(key: string): Promise<string | null> {
    try {
      const [row] = await this.sequelize.query<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = :key',
        { replacements: { key }, type: QueryTypes.SELECT },
      );
      return row?.value ?? null;
    } catch {
      return null;
    }
  }

  private async set(key: string, value: string) {
    await this.sequelize.query(
      `INSERT INTO app_settings (key, value, "updatedAt") VALUES (:key, :value, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`,
      { replacements: { key, value } },
    );
  }

  // ---------- Xabar ----------

  /** Testi bor eng yangi maqola — "Bu haftaning birinchi testi" tugmasi uchun */
  private async latestQuizSlug(): Promise<string | null> {
    const [r] = await this.sequelize.query<{ slug: string }>(
      `SELECT a.slug FROM articles a JOIN article_quizzes q ON q."articleId" = a.id
        WHERE a.status = 'published'
        ORDER BY COALESCE(a."scheduledAt", a."createdAt") DESC LIMIT 1`,
      { type: QueryTypes.SELECT },
    );
    return r?.slug ?? null;
  }

  buildText(range: string, data: Top) {
    const lines = data.top.map(
      (p, i) =>
        `${MEDALS[i] ?? `${i + 1}.`} <b>${esc(p.name)}</b> — ${p.points} ball` +
        (p.quizzes > 1 ? ` (${p.quizzes} ta test)` : ''),
    );
    const others = data.participants - data.top.length;
    return [
      `🏆 <b>Haftaning bilimdoni!</b>`,
      `${range} testlari natijasi:`,
      '',
      ...lines,
      '',
      others > 0
        ? `Yana ${others} kishi qatnashdi — hammaga rahmat! 👏`
        : 'Qatnashganlarga rahmat! 👏',
      `Har maqola ostidagi 3 ta savolni yeching: to'g'ri javob — 10 ball, hammasi to'g'ri bo'lsa +10. Keyingi dushanba g'olib siz bo'lishingiz mumkin!`,
    ].join('\n');
  }

  async buildMarkup() {
    const slug = await this.latestQuizSlug();
    const rows: { text: string; url: string }[][] = [
      [
        {
          text: "🏆 To'liq reyting",
          url: this.telegram.siteLink('/reyting', 'champion'),
        },
      ],
    ];
    if (slug)
      rows.push([
        {
          text: '🧠 Yangi testni yechish',
          url: this.telegram.articleUrl(slug, 'champion'),
        },
      ]);
    return { inline_keyboard: rows };
  }

  /** O'tgan hafta natijasi (e'lon matni bilan). Qatnashchi yo'q — text: null */
  async compose(now = new Date()) {
    const { from, to } = lastWeek(now);
    const data = await this.points.topBetween(from, to, 3);
    const range = weekRangeLabel(from, to);
    return {
      week: new Date(from.getTime() + TASHKENT_OFFSET_MS)
        .toISOString()
        .slice(0, 10),
      range,
      participants: data.participants,
      top: data.top,
      text: data.top.length ? this.buildText(range, data) : null,
    };
  }

  // ---------- Jadval ----------

  /** Dushanba 10:00 dan keyin (yoki seshanba) va bu hafta hali e'lon qilinmagan bo'lsa */
  async runIfDue(now = new Date()): Promise<'sent' | 'skipped' | 'empty' | 'failed'> {
    if (this.running || !this.telegram.configured) return 'skipped';
    if ((await this.get(K.enabled)) === 'off') return 'skipped';
    const local = new Date(now.getTime() + TASHKENT_OFFSET_MS);
    const dow = (local.getUTCDay() + 6) % 7; // dushanba = 0
    if (dow > 1 || (dow === 0 && local.getUTCHours() < POST_HOUR))
      return 'skipped';

    const c = await this.compose(now);
    if ((await this.get(K.last)) === c.week) return 'skipped';

    this.running = true;
    try {
      // Avval belgilanadi — xato bo'lsa ham haftada bir marta (kanal spam bo'lmasin)
      await this.set(K.last, c.week);
      if (!c.text) {
        await this.set(
          K.lastResult,
          JSON.stringify({ at: now.toISOString(), week: c.range, sent: false, reason: "Qatnashchi yo'q" }),
        );
        return 'empty';
      }
      await this.telegram.call('sendMessage', {
        chat_id: this.telegram.channelId,
        text: c.text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: await this.buildMarkup(),
      });
      await this.set(
        K.lastResult,
        JSON.stringify({
          at: now.toISOString(),
          week: c.range,
          sent: true,
          winner: c.top[0]?.name,
          participants: c.participants,
        }),
      );
      this.logger.log(`Haftaning bilimdoni e'lon qilindi: ${c.top[0]?.name}`);
      return 'sent';
    } catch (err: any) {
      await this.set(
        K.lastResult,
        JSON.stringify({
          at: now.toISOString(),
          week: c.range,
          sent: false,
          reason: String(err?.message ?? err).slice(0, 200),
        }),
      );
      this.logger.warn(`Haftaning bilimdoni yuborilmadi: ${err?.message}`);
      return 'failed';
    } finally {
      this.running = false;
    }
  }

  // ---------- Admin ----------

  async status(now = new Date()) {
    let last: unknown = null;
    try {
      last = JSON.parse((await this.get(K.lastResult)) ?? 'null');
    } catch {
      last = null;
    }
    const c = await this.compose(now);
    return {
      configured: this.telegram.configured,
      enabled: (await this.get(K.enabled)) !== 'off',
      hour: POST_HOUR,
      last,
      // Hozir e'lon qilinsa nima chiqadi (o'tgan hafta)
      preview: { range: c.range, participants: c.participants, top: c.top },
    };
  }

  async update(body: { enabled?: unknown }) {
    if (body.enabled !== undefined)
      await this.set(K.enabled, body.enabled ? 'on' : 'off');
    return this.status();
  }

  /** Admin: e'lon qanday ko'rinishini shaxsiy chatda ko'rish (kanalga emas) */
  async previewToAdmin(now = new Date()) {
    const c = await this.compose(now);
    const text =
      c.text ??
      `🏆 <b>Haftaning bilimdoni</b>\n${c.range}: hali qatnashchi yo'q — e'lon kanalga chiqmaydi.`;
    const ok = await this.alerts.send(`👀 <i>Sinov (kanalga chiqmadi)</i>\n\n${text}`, {
      text: "🏆 To'liq reyting",
      path: '/reyting',
    });
    if (!ok)
      throw new Error(
        'Shaxsiy xabarlar ulanmagan — admin panelda "Shaxsiy xabarlarni ulash" ni bosing',
      );
    return { sent: true, participants: c.participants };
  }
}
