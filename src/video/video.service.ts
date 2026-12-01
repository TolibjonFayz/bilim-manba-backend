import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/sequelize';
import { timingSafeEqual } from 'crypto';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { AudioService } from '../audio/audio.service';
import { CloudflareService } from '../cloudflare/cloudflare.service';
import { InstagramService } from '../publishing/instagram.service';
import { TelegramService } from '../publishing/telegram.service';

const MIN_MS = 60 * 1000;
const BOOT_DELAY_MS = 5 * MIN_MS;
const TICK_MS = 15 * MIN_MS;
const FRESH_DAYS = 3;
const MAX_FAILS = 3;
const MAX_BYTES = 40 * 1024 * 1024;

const K = {
  enabled: 'video_auto', // 'off' — o'chirilgan; yo'q — yoqilgan
  telegram: 'video_tg',
  instagram: 'video_ig',
  workerSeen: 'video_worker_seen',
  dispatchAt: 'video_dispatch_at',
  dispatchError: 'video_dispatch_error',
};

export type VideoRow = {
  articleId: number;
  title: string;
  slug: string;
  url: string | null;
  seconds: number | null;
  bytes: number | null;
  tgPostedAt: string | null;
  igPostedAt: string | null;
  fails: number;
  error: string | null;
  createdAt: string;
};

/**
 * Avtomatik qisqa video (Reels). Video Render serverida YASALMAYDI (bepul
 * tarif 512 MB — 2026-11-29 jarayonni o'ldirdi): uni GitHub Actions ishchisi
 * (.github/workflows/video.yml, scripts/video-worker.mjs) har 30 daqiqada
 * yasaydi. Bu servis faqat:
 *  - ishchiga navbatdagi maqolani beradi (yangi, audiosi bor, videosi yo'q);
 *  - tayyor MP4ni R2'ga yuklaydi va Telegram + Instagram Reels'ga joylaydi;
 *  - joylashda xato bo'lsa — 15 daqiqada qayta urinadi (3 martagacha).
 */
@Injectable()
export class VideoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VideoService.name);
  private timer?: NodeJS.Timeout;
  private publishing = new Set<number>();
  private lastTick: { at: string; result: string; reason: string; articleId?: number } | null = null;

  constructor(
    private readonly config: ConfigService,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly audio: AudioService,
    private readonly cloudflare: CloudflareService,
    private readonly telegram: TelegramService,
    private readonly instagram: InstagramService,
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
      await this.tick();
    } catch (err: any) {
      this.logger.warn(`Video: ${err?.message}`);
    }
    this.timer = setTimeout(() => void this.loop(), TICK_MS);
    this.timer.unref();
  }

  private note(result: string, reason: string, articleId?: number) {
    this.lastTick = { at: new Date().toISOString(), result, reason, articleId };
    return result;
  }

  // ---------- sozlamalar ----------

  private async get(key: string) {
    const rows = await this.sequelize.query<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = :key',
      { replacements: { key }, type: QueryTypes.SELECT },
    );
    return rows[0]?.value ?? null;
  }

  private async set(key: string, value: string) {
    await this.sequelize.query(
      `INSERT INTO app_settings (key, value, "updatedAt") VALUES (:key, :value, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`,
      { replacements: { key, value } },
    );
  }

  private async on(key: string) {
    return (await this.get(key)) !== 'off';
  }

  // ---------- ishchi (GitHub Actions) ----------

  /** Ishchi kaliti: env VIDEO_WORKER_TOKEN (yo'q bo'lsa — ishchi ishlamaydi) */
  checkWorker(token?: string | null) {
    const want = (this.config.get<string>('VIDEO_WORKER_TOKEN') ?? '').trim();
    const got = String(token ?? '').trim();
    const ok =
      want.length >= 16 &&
      got.length === want.length &&
      timingSafeEqual(Buffer.from(got), Buffer.from(want));
    if (!ok) throw new BadRequestException("Ishchi kaliti noto'g'ri");
  }

  /** Yangi (≤3 kun), audiosi bor, videosi hali yasalmagan (xato bo'lsa <3 urinish) */
  async nextArticleId(now = new Date()): Promise<number | null> {
    const rows = await this.sequelize.query<{ id: number }>(
      `SELECT a.id FROM articles a
         JOIN article_audio au ON au."articleId" = a.id
         LEFT JOIN article_video v ON v."articleId" = a.id
        WHERE a.status = 'published'
          AND COALESCE(a."scheduledAt", a."createdAt") > :since
          AND (v."articleId" IS NULL OR (v.url IS NULL AND v.fails < :max))
        ORDER BY COALESCE(a."scheduledAt", a."createdAt") DESC
        LIMIT 1`,
      {
        replacements: {
          since: new Date(now.getTime() - FRESH_DAYS * 24 * 60 * MIN_MS),
          max: MAX_FAILS,
        },
        type: QueryTypes.SELECT,
      },
    );
    return rows[0]?.id ?? null;
  }

  /** Ishchiga: navbatdagi maqola (matn, muqova, audio manzili) yoki null */
  async nextJob(now = new Date()) {
    await this.set(K.workerSeen, now.toISOString());
    if (!(await this.on(K.enabled))) return null;
    const id = await this.nextArticleId(now);
    if (!id) return null;
    const src = await this.audio.videoSource(id);
    const [au] = await this.sequelize.query<{ url: string }>(
      'SELECT url FROM article_audio WHERE "articleId" = :id',
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    return { articleId: id, ...src, audioUrl: au.url };
  }

  /** Ishchidan tayyor MP4: R2'ga yuklanadi, keyin fonda joylanadi */
  async acceptVideo(articleId: number, mp4: Buffer, seconds: number) {
    if (!Buffer.isBuffer(mp4) || mp4.length < 10_000 || mp4.length > MAX_BYTES)
      throw new BadRequestException("Video fayl noto'g'ri");
    if (mp4.subarray(4, 8).toString('latin1') !== 'ftyp')
      throw new BadRequestException('MP4 emas');
    const [a] = await this.sequelize.query<{ slug: string }>(
      'SELECT slug FROM articles WHERE id = :id',
      { replacements: { id: articleId }, type: QueryTypes.SELECT },
    );
    if (!a) throw new BadRequestException('Maqola topilmadi');
    const url = await this.cloudflare.uploadVideo(
      mp4,
      `videos/${articleId}-${a.slug}-${Date.now().toString(36)}.mp4`.slice(0, 200),
    );
    const secs = Math.round(Number(seconds) || 0) || null;
    await this.sequelize.query(
      `INSERT INTO article_video ("articleId", url, seconds, bytes)
       VALUES (:id, :url, :secs, :bytes)
       ON CONFLICT ("articleId") DO UPDATE SET url = EXCLUDED.url, seconds = EXCLUDED.seconds,
         bytes = EXCLUDED.bytes, error = NULL, fails = 0`,
      { replacements: { id: articleId, url, secs, bytes: mp4.length } },
    );
    this.logger.log(`Video qabul qilindi (${articleId}): ${(mp4.length / 1e6).toFixed(1)} MB`);
    void this.publish(articleId).catch((err) =>
      this.logger.warn(`Video joylanmadi (${articleId}): ${err?.message}`),
    );
    return { url };
  }

  /** Ishchi yasay olmadi — xato yoziladi (3 martadan keyin navbatdan chiqadi) */
  async workerFailed(articleId: number, error: string) {
    const msg = `Yasashda: ${String(error ?? '').slice(0, 400)}`;
    await this.sequelize.query(
      `INSERT INTO article_video ("articleId", error, fails) VALUES (:id, :msg, 1)
       ON CONFLICT ("articleId") DO UPDATE SET error = :msg, fails = article_video.fails + 1`,
      { replacements: { id: articleId, msg } },
    );
    this.note('failed', msg.slice(0, 160), articleId);
    return { ok: true };
  }

  // ---------- joylash ----------

  /** Testlar uchun: soxta fetch (GitHub API) */
  fetchOverride?: typeof fetch;

  private get dispatchToken() {
    return (this.config.get<string>('GITHUB_DISPATCH_TOKEN') ?? '').trim();
  }

  /**
   * GitHub'ning jadvalli ishga tushirishi (cron) bepul repolarda soatlab
   * kechikadi (2026-11-30: "har 30 daqiqa" o'rniga kuniga 2–3 marta). Shuning
   * uchun navbatda maqola bo'lsa server ishchini o'zi chaqiradi
   * (workflow_dispatch). Env GITHUB_DISPATCH_TOKEN — Actions: Read and write.
   * Ko'pi bilan 20 daqiqada bir marta.
   */
  async maybeDispatch(now = new Date()): Promise<'sent' | 'skipped' | 'failed'> {
    if (!this.dispatchToken) return 'skipped';
    if (!(await this.on(K.enabled))) return 'skipped';
    if (!(await this.nextArticleId(now))) return 'skipped';
    const last = await this.get(K.dispatchAt);
    if (last && now.getTime() - Date.parse(last) < 20 * MIN_MS) return 'skipped';
    await this.set(K.dispatchAt, now.toISOString());
    const repo = (this.config.get<string>('GITHUB_DISPATCH_REPO') ?? 'TolibjonFayz/bilim-manba-backend').trim();
    try {
      const res = await (this.fetchOverride ?? fetch)(
        `https://api.github.com/repos/${repo}/actions/workflows/video.yml/dispatches`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.dispatchToken}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'bilim-manba-backend',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ref: 'master' }),
          signal: AbortSignal.timeout(20000),
        },
      );
      if (res.status !== 204) {
        const j: any = await res.json().catch(() => ({}));
        throw new Error(`GitHub ${res.status}: ${j?.message ?? ''}`.trim());
      }
      await this.set(K.dispatchError, '');
      this.logger.log('Video ishchisi (GitHub) chaqirildi');
      return 'sent';
    } catch (err: any) {
      const msg = String(err?.message ?? err).slice(0, 200);
      await this.set(K.dispatchError, msg);
      this.logger.warn(`GitHub ishchisini chaqirib bo'lmadi: ${msg}`);
      return 'failed';
    }
  }

  /** Har 15 daqiqa: navbat bo'lsa GitHub ishchisini chaqirish + joylanmagan videolar */
  async tick(): Promise<string> {
    if (!(await this.on(K.enabled))) return this.note('skipped', "o'chirilgan");
    await this.maybeDispatch().catch(() => 'failed');
    const [r] = await this.sequelize.query<{ articleId: number }>(
      `SELECT "articleId" FROM article_video
        WHERE url IS NOT NULL AND error IS NOT NULL AND fails < :max
        ORDER BY "createdAt" DESC LIMIT 1`,
      { replacements: { max: MAX_FAILS }, type: QueryTypes.SELECT },
    );
    if (!r) return this.note('idle', 'joylanmagan video yo\'q');
    return this.publish(r.articleId);
  }

  /** Telegram + Instagram Reels (har biri bir marta) */
  async publish(articleId: number): Promise<string> {
    if (this.publishing.has(articleId)) return 'skipped';
    this.publishing.add(articleId);
    const errors: string[] = [];
    try {
      const [v] = await this.sequelize.query<{ url: string; seconds: number; tgPostedAt: any; igPostedAt: any }>(
        'SELECT url, seconds, "tgPostedAt", "igPostedAt" FROM article_video WHERE "articleId" = :id AND url IS NOT NULL',
        { replacements: { id: articleId }, type: QueryTypes.SELECT },
      );
      if (!v) return 'skipped';
      const meta = await this.meta(articleId);
      if (!v.tgPostedAt && this.telegram.configured && (await this.on(K.telegram))) {
        try {
          await this.telegram.sendArticleVideo({
            title: meta.title,
            slug: meta.slug,
            url: v.url,
            seconds: Number(v.seconds ?? 0),
          });
          await this.mark(articleId, 'tgPostedAt');
        } catch (err: any) {
          errors.push(`Telegram: ${err?.message}`);
        }
      }
      if (!v.igPostedAt && this.instagram.configured && (await this.on(K.instagram))) {
        try {
          await this.instagram.publishReel(v.url, this.instagram.buildCaption(meta));
          await this.mark(articleId, 'igPostedAt');
        } catch (err: any) {
          errors.push(`Instagram: ${err?.message}`);
        }
      }
    } finally {
      this.publishing.delete(articleId);
    }
    if (errors.length) {
      const msg = errors.join(' · ').slice(0, 500);
      await this.sequelize.query(
        'UPDATE article_video SET error = :msg, fails = fails + 1 WHERE "articleId" = :id',
        { replacements: { id: articleId, msg } },
      );
      this.logger.warn(`Video (${articleId}): ${msg}`);
      return this.note('failed', msg.slice(0, 160), articleId);
    }
    await this.sequelize.query('UPDATE article_video SET error = NULL WHERE "articleId" = :id', {
      replacements: { id: articleId },
    });
    return this.note('done', 'video joylandi', articleId);
  }

  private async mark(id: number, col: 'tgPostedAt' | 'igPostedAt') {
    await this.sequelize.query(`UPDATE article_video SET "${col}" = now() WHERE "articleId" = :id`, {
      replacements: { id },
    });
  }

  private async meta(id: number) {
    const [a] = await this.sequelize.query<{ title: string; slug: string; excerpt: string; tags: string; category: string | null }>(
      `SELECT a.title, a.slug, a.excerpt, a.tags, c.name AS category FROM articles a
         LEFT JOIN categories c ON c.id = a."categoryId" WHERE a.id = :id`,
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    return { ...a, category: { name: a.category ?? undefined } };
  }

  // ---------- admin ----------

  /** Admin: joylanmay qolgan videoni qayta joylash (fonda) */
  runNow() {
    void this.tick().catch((err) => this.logger.warn(`Video (qo'lda): ${err?.message}`));
    return { started: true };
  }

  async settings(body: { enabled?: boolean; telegram?: boolean; instagram?: boolean }) {
    if (typeof body.enabled === 'boolean') await this.set(K.enabled, body.enabled ? 'on' : 'off');
    if (typeof body.telegram === 'boolean') await this.set(K.telegram, body.telegram ? 'on' : 'off');
    if (typeof body.instagram === 'boolean') await this.set(K.instagram, body.instagram ? 'on' : 'off');
    return this.status();
  }

  async status() {
    const recent = await this.sequelize.query<VideoRow>(
      `SELECT v."articleId", a.title, a.slug, v.url, v.seconds, v.bytes, v."tgPostedAt", v."igPostedAt",
              v.fails, v.error, v."createdAt"
         FROM article_video v JOIN articles a ON a.id = v."articleId"
        ORDER BY v."createdAt" DESC LIMIT 6`,
      { type: QueryTypes.SELECT },
    );
    return {
      enabled: await this.on(K.enabled),
      telegram: await this.on(K.telegram),
      instagram: await this.on(K.instagram),
      telegramConfigured: this.telegram.configured,
      instagramConfigured: this.instagram.configured,
      workerConfigured: (this.config.get<string>('VIDEO_WORKER_TOKEN') ?? '').trim().length >= 16,
      dispatchConfigured: Boolean(this.dispatchToken),
      dispatchAt: await this.get(K.dispatchAt),
      dispatchError: (await this.get(K.dispatchError)) || null,
      workerSeenAt: await this.get(K.workerSeen),
      lastTick: this.lastTick,
      pending: (await this.nextArticleId()) !== null,
      recent,
    };
  }
}
