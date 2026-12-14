import { parseLlmJson } from '../drafts/json-repair';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { createLlm, Llm } from '../drafts/llm';

/** Maktab navbatidagi mavzu: Wikipedia nomi + o'zbekcha nom, fan (bo'lim) va sinf */
export interface SchoolTopic {
  topic: string;
  title: string;
  subject: string;
  grade: number | null;
}

const QUEUE_KEY = 'school_queue';
const USED_KEY = 'school_used';
// Navbat tugaganda AI bir yo'la shuncha yangi mavzu taklif qiladi
const REFILL = 20;

const clean = (s: unknown, max: number) =>
  String(s ?? '')
    .replace(/[‘’ʻʼ`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** Maktab fanlari (bo'lim nomidan farqli bo'lishi mumkin: "Kompyuter fanlari" → Informatika) */
export const SCHOOL_SUBJECTS = [
  'Tarix',
  'Biologiya',
  'Fizika',
  'Kimyo',
  'Geografiya',
  'Matematika',
  'Informatika',
  'Adabiyot',
  'Ona tili',
  'Ingliz tili',
];
const SUBJECT_WORDS: [RegExp, string][] = [
  [/^(informatika|kompyuter|axborot)/, 'Informatika'],
  [/^biolog/, 'Biologiya'],
  [/^(tarix|jahon tarix|o'?zbekiston tarix)/, 'Tarix'],
  [/^(matem|algebra|geometr)/, 'Matematika'],
  [/^fizik/, 'Fizika'],
  [/^kimyo/, 'Kimyo'],
  [/^geograf/, 'Geografiya'],
  [/^adabiyot/, 'Adabiyot'],
  [/^ona tili/, 'Ona tili'],
  [/^ingliz/, 'Ingliz tili'],
];
/** Saytdagi eski nomlar → maktab fani */
const normalizeSubject = (s: string) =>
  /^kompyuter fanlari$/i.test(s.trim()) ? 'Informatika' : s;

export type SchoolDemand = { subject: string; grade: number; impressions: number };

/**
 * Google qidiruv so'rovlaridan "N-sinf FAN" talabi: "10 sinf informatika",
 * "8-sinf biologiya mavzulari", "informatika 10 sinf", "6 sinf o'zbekiston
 * tarixi". Sof funksiya (testlanadi). Ko'rinishlar soni bo'yicha kamayish tartibida.
 */
export function schoolDemand(
  rows: { query: string; impressions: number }[],
): SchoolDemand[] {
  const acc = new Map<string, SchoolDemand>();
  for (const r of rows) {
    const q = String(r.query ?? '')
      .toLowerCase()
      .replace(/[‘’ʻʼ`õ]/g, (c) => (c === 'õ' ? "o'" : "'"))
      .replace(/\s+/g, ' ')
      .trim();
    const m =
      q.match(/(\d{1,2})\s*-?\s*sin[iy]?f\w*\s+(.+)/) ??
      q.match(/^(.+?)\s+(\d{1,2})\s*-?\s*sin[iy]?f/);
    if (!m) continue;
    const [grade, rest] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
    const g = Number(grade);
    if (!(g >= 1 && g <= 11)) continue;
    const words = rest.replace(/^(maktab|uz|maktab uz)\s+/, '').trim();
    const subject = SUBJECT_WORDS.find(([re]) => re.test(words))?.[1];
    if (!subject) continue;
    const k = `${subject}|${g}`;
    const cur = acc.get(k) ?? { subject, grade: g, impressions: 0 };
    cur.impressions += Number(r.impressions) || 0;
    acc.set(k, cur);
  }
  return [...acc.values()].sort((a, b) => b.impressions - a.impressions);
}

/** Sarlavhadan sinf va fan: "8-sinf biologiya mavzulari: ..." → {Biologiya, 8} */
export function schoolFromTitle(title: string): { subject: string; grade: number } | null {
  const d = schoolDemand([{ query: String(title ?? ''), impressions: 1 }])[0];
  return d ? { subject: d.subject, grade: d.grade } : null;
}

const gradeOf = (g: unknown): number | null => {
  const n = Math.round(Number(g));
  return Number.isFinite(n) && n >= 1 && n <= 11 ? n : null;
};

/**
 * Maktab o'quvchilari uchun maqolalar: O'zbekiston maktab dasturidagi
 * mavzular (fan va sinf bilan). Jadval school_articles — qaysi maqola qaysi
 * fan va sinf uchun. /maktab sahifasi va maqoladagi "O'quvchilar uchun" belgisi.
 *
 * Kunlik AI qoralama navbat bilan shu manbadan ham yozadi (DraftsService):
 * mavzu school_queue'dan olinadi, tugasa AI yangilarini taklif qiladi.
 */
@Injectable()
export class SchoolService {
  private readonly logger = new Logger(SchoolService.name);
  /** Testlar uchun: soxta model */
  llmOverride?: Llm;
  /**
   * Google qidiruv talabi (DraftsService ulaydi: SearchConsoleService.demand).
   * Bor bo'lsa — yangi mavzular avvalo odamlar qidirayotgan, lekin saytda
   * maqolasi kam sinf-fanlar uchun tanlanadi.
   */
  demandProvider?: () => Promise<{ query: string; impressions: number }[]>;

  constructor(
    private readonly config: ConfigService,
    @InjectConnection() private readonly sequelize: Sequelize,
  ) {}

  private q<T extends object = any>(
    sql: string,
    replacements: Record<string, unknown> = {},
  ): Promise<T[]> {
    return this.sequelize.query<T>(sql, {
      replacements,
      type: QueryTypes.SELECT,
    });
  }

  private exec(sql: string, replacements: Record<string, unknown> = {}) {
    return this.sequelize.query(sql, { replacements });
  }

  private async getJson<T>(key: string, fallback: T): Promise<T> {
    try {
      const [row] = await this.q<{ value: string }>(
        'SELECT value FROM app_settings WHERE key = :key',
        { key },
      );
      return row ? (JSON.parse(row.value) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private async setJson(key: string, value: unknown) {
    await this.exec(
      `INSERT INTO app_settings (key, value, "updatedAt") VALUES (:key, :value, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`,
      { key, value: JSON.stringify(value) },
    );
  }

  private getLlm(): Llm | null {
    return (
      this.llmOverride ??
      createLlm({
        geminiKey: this.config.get<string>('GEMINI_API_KEY'),
        geminiModel: this.config.get<string>('GEMINI_MODEL'),
        geminiFallbacks: this.config.get<string>('GEMINI_FALLBACK_MODELS'),
        groqKey: this.config.get<string>('GROQ_API_KEY'),
        groqModel: this.config.get<string>('GROQ_MODEL'),
      })
    );
  }

  // ---------- Ochiq ----------

  /** /maktab sahifasi: chop etilgan maktab maqolalari (yangilari birinchi) */
  async listPublic() {
    return this.q(
      `SELECT a.id, a.title, a.slug, a.excerpt, a."coverImage", a."createdAt",
              s.subject, s.grade
       FROM school_articles s JOIN articles a ON a.id = s."articleId"
       WHERE a.status = 'published' AND NOT s.hidden
       ORDER BY a."createdAt" DESC`,
    );
  }

  /** Maqola sahifasidagi belgi uchun: {subject, grade} yoki null */
  async forArticle(articleId: number) {
    try {
      const [row] = await this.q<{ subject: string; grade: number | null }>(
        'SELECT subject, grade FROM school_articles WHERE "articleId" = :id AND NOT hidden',
        { id: articleId },
      );
      if (!row) return null;
      // Shu sinf-fanning boshqa mavzulari (bo'lmasa — shu fanning yaqin sinflari):
      // o'quvchiga keyingi mavzu, Google'ga sinf sahifasi bilan ichki bog'lanish
      const siblings = await this.q<{ slug: string; title: string; grade: number | null }>(
        `SELECT a.slug, a.title, s.grade FROM school_articles s
           JOIN articles a ON a.id = s."articleId"
          WHERE s.subject = :subject AND NOT s.hidden AND a.status = 'published'
            AND a.id <> :id
          ORDER BY (s.grade IS NOT DISTINCT FROM :grade) DESC,
                   abs(COALESCE(s.grade, 0) - COALESCE(:grade, 0)), a."createdAt" DESC
          LIMIT 5`,
        { subject: row.subject, grade: row.grade, id: articleId },
      );
      return { ...row, siblings };
    } catch {
      return null;
    }
  }

  async mark(articleId: number, subject: string, grade: number | null) {
    await this.exec(
      `INSERT INTO school_articles ("articleId", subject, grade, "createdAt")
       VALUES (:id, :subject, :grade, now())
       ON CONFLICT ("articleId") DO UPDATE SET subject = EXCLUDED.subject, grade = EXCLUDED.grade`,
      {
        id: articleId,
        subject: normalizeSubject(clean(subject, 60)) || 'Umumiy',
        grade,
      },
    );
  }

  /**
   * Sarlavhasida "N-sinf FAN" bor, lekin maktabga belgilanmagan chop etilgan
   * maqolalar (masalan, Google talabidan yozilgan "8-sinf biologiya mavzulari")
   */
  async markByTitles(): Promise<number> {
    const rows = await this.q<{ id: number; title: string }>(
      `SELECT a.id, a.title FROM articles a
         LEFT JOIN school_articles s ON s."articleId" = a.id
        WHERE a.status = 'published' AND s."articleId" IS NULL`,
    );
    let n = 0;
    for (const r of rows) {
      const m = schoolFromTitle(r.title);
      if (!m) continue;
      await this.mark(r.id, m.subject, m.grade);
      n++;
    }
    if (n) this.logger.log(`Sarlavhasidan maktabga belgilandi: ${n} ta maqola`);
    return n;
  }

  /** Bir fanni boshqasiga qo'shish (masalan, "Kompyuter fanlari" → "Informatika") */
  async mergeSubject(from: string, to: string) {
    await this.exec('UPDATE school_articles SET subject = :to WHERE subject = :from', {
      from,
      to,
    });
  }

  // ---------- Admin ----------

  /**
   * Admin ro'yxati: belgilangan hamma maqolalar (yashirilganlari ham).
   * Yashirilgani /maktab'da va maqoladagi belgida chiqmaydi, AI uni qayta
   * belgilamaydi (qator saqlanadi).
   */
  async adminList() {
    return this.q(
      `SELECT a.id, a.title, a.slug, a.status, c.name AS category,
              s.subject, s.grade, s.hidden, s."createdAt"
       FROM school_articles s JOIN articles a ON a.id = s."articleId"
       LEFT JOIN categories c ON c.id = a."categoryId"
       ORDER BY s.hidden, a."createdAt" DESC`,
    );
  }

  /** Admin: fan, sinf yoki yashirish/qaytarish; yangi maqola bo'lsa — qo'shadi */
  async adminSave(
    articleId: number,
    body: { subject?: unknown; grade?: unknown; hidden?: unknown },
  ) {
    const [article] = await this.q<{ id: number }>(
      'SELECT id FROM articles WHERE id = :id',
      { id: articleId },
    );
    if (!article) throw new NotFoundException('Maqola topilmadi');
    const [cur] = await this.q<{
      subject: string;
      grade: number | null;
      hidden: boolean;
    }>(
      'SELECT subject, grade, hidden FROM school_articles WHERE "articleId" = :id',
      { id: articleId },
    );
    const subject =
      body.subject !== undefined ? clean(body.subject, 60) : cur?.subject;
    if (!subject) throw new BadRequestException('Fan nomini kiriting');
    const grade =
      body.grade !== undefined ? gradeOf(body.grade) : (cur?.grade ?? null);
    const hidden =
      body.hidden !== undefined ? Boolean(body.hidden) : (cur?.hidden ?? false);
    await this.exec(
      `INSERT INTO school_articles ("articleId", subject, grade, hidden, "createdAt")
       VALUES (:id, :subject, :grade, :hidden, now())
       ON CONFLICT ("articleId") DO UPDATE
         SET subject = EXCLUDED.subject, grade = EXCLUDED.grade, hidden = EXCLUDED.hidden`,
      { id: articleId, subject, grade, hidden },
    );
    return { articleId, subject, grade, hidden };
  }

  // ---------- Maktab mavzulari navbati ----------

  async queue(): Promise<SchoolTopic[]> {
    const v = await this.getJson<unknown>(QUEUE_KEY, []);
    return Array.isArray(v) ? (v as SchoolTopic[]) : [];
  }

  /**
   * Navbatdagi maktab mavzusi (olib tashlanadi va "ishlatilgan"ga yoziladi).
   * Navbat bo'sh bo'lsa — AI maktab dasturidan yangi mavzular taklif qiladi.
   */
  async nextTopic(): Promise<SchoolTopic | null> {
    let list = await this.queue();
    if (!list.length) {
      list = await this.refill();
      if (!list.length) return null;
    }
    const [next, ...rest] = list;
    await this.setJson(QUEUE_KEY, rest);
    const used = await this.getJson<string[]>(USED_KEY, []);
    used.push(next.topic.toLowerCase());
    await this.setJson(USED_KEY, used.slice(-1000));
    return next;
  }

  /**
   * Qidiruvda talab bor, saytda maqolasi kam sinf-fanlar (eng ko'pi 8 ta):
   * "10-sinf Informatika — 384 ko'rinish, saytda 1 ta maqola"
   */
  async demandFocus(): Promise<(SchoolDemand & { have: number })[]> {
    if (!this.demandProvider) return [];
    let rows: { query: string; impressions: number }[] = [];
    try {
      rows = await this.demandProvider();
    } catch {
      return [];
    }
    const counts = await this.q<{ subject: string; grade: number; n: number }>(
      `SELECT subject, grade, count(*)::int AS n FROM school_articles
        WHERE NOT hidden GROUP BY subject, grade`,
    );
    const have = (s: string, g: number) =>
      counts
        .filter((c) => normalizeSubject(c.subject) === s && Number(c.grade) === g)
        .reduce((n, c) => n + Number(c.n), 0);
    return schoolDemand(rows)
      .filter((d) => d.impressions >= 5)
      .map((d) => ({ ...d, have: have(d.subject, d.grade) }))
      .filter((d) => d.have < 8)
      .slice(0, 8);
  }

  /** AI maktab dasturidan saytda hali yo'q mavzular ro'yxatini tuzadi */
  async refill(count = REFILL): Promise<SchoolTopic[]> {
    const llm = this.getLlm();
    if (!llm) return [];
    const focus = await this.demandFocus();
    const [categories, existing, used] = await Promise.all([
      this.q<{ name: string }>('SELECT name FROM categories ORDER BY id'),
      this.q<{ title: string }>(
        'SELECT title FROM articles ORDER BY "createdAt" DESC LIMIT 200',
      ),
      this.getJson<string[]>(USED_KEY, []),
    ]);
    const subjects = [
      ...new Set([...SCHOOL_SUBJECTS, ...categories.map((c) => c.name)]),
    ];
    const focusText = focus.length
      ? `\nENG AVVALO (ro'yxat boshida) shu sinf-fanlar uchun mavzular ber — o'quvchilar ularni Google'da ko'p qidiryapti, saytda esa maqola kam. Har biriga 2–3 ta, aynan o'sha sinf darsligidagi mavzular (subject va grade aynan shunday bo'lsin):\n${focus
          .map(
            (f) =>
              `- ${f.grade}-sinf ${f.subject} (qidiruvda ${f.impressions} marta ko'rindi, saytda ${f.have} ta maqola)`,
          )
          .join('\n')}\nQolganlari — boshqa fan va sinflar, aralash.\n`
      : '';
    let list: SchoolTopic[] = [];
    try {
      const raw = await llm.json(
        `Sen O'zbekiston umumta'lim maktablari uchun ilmiy-ommabop maqolalar rejalashtiruvchi tajribali o'qituvchisan.
5–11-sinflar dasturida o'tiladigan, o'quvchilar uy vazifasi va imtihonga tayyorlanishda Google'dan ko'p qidiradigan ${count} ta mavzu tanla (tarix, biologiya, fizika, kimyo, geografiya, matematika, informatika va h.k.).
Har mavzu uchun:
- title — o'zbekcha mavzu nomi, darslikdagidek (masalan: "Fotosintez", "Amir Temur davlati", "Nyutonning harakat qonunlari");
- topic — shu mavzuni yorituvchi INGLIZCHA Wikipedia maqolasining aynan nomi;
- subject — saytdagi bo'limlardan biri: ${subjects.join(', ')};
- grade — odatda o'tiladigan sinf (5–11).
${focusText}Fanlar va sinflar aralash bo'lsin; saytda bor maqolalarni va avval ishlatilgan mavzularni takrorlama. Musulmon oila o'quvchisiga mos bo'lsin.
Saytdagi maqolalar:
${existing.map((a) => `- ${a.title}`).join('\n')}
Avval ishlatilgan mavzular: ${used.slice(-150).join('; ') || "yo'q"}
Javob faqat JSON: {"topics": [{"title": "...", "topic": "...", "subject": "...", "grade": 7}]}`,
        'Maktab mavzulari',
      );
      const j = parseLlmJson(raw);
      const seen = new Set(used);
      list = (Array.isArray(j?.topics) ? j.topics : [])
        .map((t: any) => ({
          title: clean(t?.title, 120),
          topic: clean(t?.topic, 200),
          subject:
            subjects.find(
              (s) => s.toLowerCase() === clean(t?.subject, 60).toLowerCase(),
            ) ?? '',
          grade: gradeOf(t?.grade),
        }))
        .filter((t: SchoolTopic) => {
          const k = t.topic.toLowerCase();
          if (!t.topic || !t.title || !t.subject || seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, count);
    } catch (err: any) {
      this.logger.warn(`Maktab mavzulari tuzilmadi: ${err?.message}`);
      return [];
    }
    // Yangilari boshida, navbatdagi eskilari keyin (takrorlanmasdan)
    const old = await this.queue();
    const keys = new Set(list.map((t) => t.topic.toLowerCase()));
    await this.setJson(QUEUE_KEY, [
      ...list,
      ...old.filter((t) => !keys.has(t.topic.toLowerCase())),
    ]);
    this.logger.log(
      `Maktab navbati to'ldirildi: ${list.length} ta mavzu${focus.length ? ` (qidiruv talabi: ${focus.map((f) => `${f.grade}-${f.subject}`).join(', ')})` : ''}`,
    );
    return list;
  }

  /**
   * Mavjud chop etilgan maqolalardan maktab o'quvchilariga mosini AI belgilaydi
   * (fan va sinf bilan). Mos bo'lmasa — belgilamaydi.
   */
  async classifyExisting(max = 20) {
    const llm = this.getLlm();
    if (!llm) return [];
    const pool = await this.q<{
      id: number;
      title: string;
      excerpt: string | null;
      category: string | null;
    }>(
      `SELECT a.id, a.title, a.excerpt, c.name AS category FROM articles a
       LEFT JOIN categories c ON c.id = a."categoryId"
       LEFT JOIN school_articles s ON s."articleId" = a.id
       WHERE a.status = 'published' AND s."articleId" IS NULL
       ORDER BY a."createdAt" DESC LIMIT 200`,
    );
    if (!pool.length) return [];
    let picks: { n: number; subject: string; grade: number | null }[] = [];
    try {
      const raw = await llm.json(
        `Sen O'zbekiston maktab o'qituvchisisan. Ro'yxatdagi maqolalardan maktab o'quvchilariga (5–11-sinf) dars mavzusini tushunish yoki uy vazifasi uchun FOYDALI bo'ladiganlarini tanla: maktab dasturidagi fan mavzusiga (tarix, biologiya, fizika, kimyo, geografiya, matematika, informatika, adabiyot) bevosita tegishli bo'lsin.
Tanlama: sport yangiliklari, film va o'yin sharhlari, mashhurlar haqidagi maqolalar, dasturdan uzoq tor mavzular. Eng ko'pi ${max} ta; mosi kam bo'lsa — kamroq.
Har biri uchun: n (raqam), subject (fan nomi o'zbekcha, masalan "Biologiya"), grade (odatda o'tiladigan sinf 5–11).
Javob faqat JSON: {"picks": [{"n": 0, "subject": "...", "grade": 8}]}`,
        pool
          .map(
            (a, i) =>
              `${i}) [${a.category ?? '-'}] ${a.title} — ${String(a.excerpt ?? '').slice(0, 120)}`,
          )
          .join('\n'),
      );
      const j = parseLlmJson(raw);
      picks = (Array.isArray(j?.picks) ? j.picks : []).map((p: any) => ({
        n: Number(p?.n),
        subject: clean(p?.subject, 60),
        grade: gradeOf(p?.grade),
      }));
    } catch (err: any) {
      this.logger.warn(`Mavjud maqolalar belgilanmadi: ${err?.message}`);
      return [];
    }
    const done: { id: number; title: string }[] = [];
    const seen = new Set<number>();
    for (const p of picks) {
      if (!Number.isInteger(p.n) || !pool[p.n] || seen.has(p.n) || !p.subject)
        continue;
      seen.add(p.n);
      await this.mark(pool[p.n].id, p.subject, p.grade);
      done.push({ id: pool[p.n].id, title: pool[p.n].title });
      if (done.length >= max) break;
    }
    if (done.length)
      this.logger.log(`Maktab uchun belgilandi: ${done.length} ta maqola`);
    return done;
  }
}
