import { Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { guestName, isGuestId } from './quiz-guests';

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TOP = 50;

/** Har to'g'ri javob — 10 ball, hammasi to'g'ri bo'lsa — yana 10 ball */
export const POINTS_PER_CORRECT = 10;
export const PERFECT_BONUS = 10;

export const pointsFor = (correct: number, total: number) =>
  correct * POINTS_PER_CORRECT +
  (total > 0 && correct === total ? PERFECT_BONUS : 0);

export type Period = 'week' | 'month' | 'all';

/** Test yechayotgan kishi: kirgan foydalanuvchi yoki mehmon (brauzer ID) */
export interface Player {
  userId?: number;
  guestId?: string;
}

/** Davr boshi (Toshkent vaqti): hafta — dushanba 00:00, oy — 1-kun 00:00 */
export function periodStart(period: Period, now = new Date()): Date | null {
  if (period === 'all') return null;
  const local = new Date(now.getTime() + TASHKENT_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  if (period === 'week') {
    const dow = (local.getUTCDay() + 6) % 7; // dushanba = 0
    local.setTime(local.getTime() - dow * DAY_MS);
  } else {
    local.setUTCDate(1);
  }
  return new Date(local.getTime() - TASHKENT_OFFSET_MS);
}

/** "Tolibjon Fayzullayev" → "Tolibjon F." (reytingda to'liq familiya ko'rinmasin) */
export function publicName(fullName: string | null | undefined) {
  const parts = String(fullName ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'Foydalanuvchi';
  return parts.length > 1
    ? `${parts[0]} ${parts[1].charAt(0).toUpperCase()}.`
    : parts[0];
}

/** O'yinchi kaliti (reytingda): "u12" yoki "g<uuid>" */
const pidOf = (p: Player) =>
  p.userId ? `u${p.userId}` : p.guestId ? `g${p.guestId.toLowerCase()}` : null;

/**
 * Hamma o'yinchilarning ballari bitta jadvaldek: foydalanuvchilar (adminsiz)
 * va hali akkauntga ko'chirilmagan mehmonlar. :start — davr boshi (yoki null).
 */
/** Taklif: kod alifbosi (adashtiradigan belgilarsiz), uzunligi, ball, kunlik chegara */
const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const REF_LEN = 7;
const REF_POINTS = 20;
const REF_DAILY_MAX = 5;

/** O'yinchining o'z testlari (adminlar va ko'chirilgan mehmonlar ham) — taklif tekshiruvi uchun */
const SCORES_ALL = `
  SELECT 'u' || "userId" AS pid, total FROM quiz_scores
  UNION ALL
  SELECT 'g' || lower("guestId"), total FROM quiz_guest_scores`;

const SCORES = `
  SELECT 'u' || s."userId" AS pid, u."fullName" AS name, false AS guest,
         s.points, s.correct, s.total, s."createdAt"
  FROM quiz_scores s JOIN users u ON u.id = s."userId"
  WHERE u.role <> 'admin'
  UNION ALL
  SELECT 'g' || lower(g."guestId"), g.name, true,
         s.points, s.correct, s.total, s."createdAt"
  FROM quiz_guest_scores s JOIN quiz_guests g ON g."guestId" = s."guestId"
  WHERE g."userId" IS NULL`;

interface Row {
  pid: string;
  name: string;
  guest: boolean;
  points: string | number;
  quizzes: string | number;
  correct: string | number;
  total: string | number;
}

/**
 * Test ballari va reyting. Har maqola testi uchun ball faqat birinchi
 * urinishda beriladi (foydalanuvchi: quiz_scores, mehmon: quiz_guest_scores).
 * Mehmon kirsa/ro'yxatdan o'tsa — merge() ballarini akkauntga ko'chiradi.
 * Adminlar reytingda ko'rinmaydi (ular testlarni sinab ko'radi).
 */
@Injectable()
export class QuizPointsService {
  constructor(@InjectConnection() private readonly sequelize: Sequelize) {}

  private q<T extends object>(
    sql: string,
    replacements: Record<string, unknown>,
  ) {
    return this.sequelize.query<T>(sql, {
      replacements,
      type: QueryTypes.SELECT,
    });
  }

  /** Mehmon yozuvi (taxallusi bilan) — birinchi marta ko'ringanda yaratiladi */
  async ensureGuest(guestId: string) {
    if (!isGuestId(guestId)) return;
    await this.sequelize.query(
      `INSERT INTO quiz_guests ("guestId", name, "createdAt") VALUES (:id, :name, now())
       ON CONFLICT ("guestId") DO NOTHING`,
      { replacements: { id: guestId.toLowerCase(), name: guestName(guestId) } },
    );
  }

  /** Ball yozadi. Shu test uchun avval ball olingan bo'lsa — awarded: false */
  async award(
    player: Player | number,
    articleId: number,
    correct: number,
    total: number,
  ) {
    const p: Player = typeof player === 'number' ? { userId: player } : player;
    const points = pointsFor(correct, total);
    let rows: { points: number }[] = [];
    if (p.userId) {
      rows = await this.q<{ points: number }>(
        `INSERT INTO quiz_scores ("userId", "articleId", correct, total, points, "createdAt")
         VALUES (:id, :articleId, :correct, :total, :points, now())
         ON CONFLICT ("userId", "articleId") DO NOTHING
         RETURNING points`,
        { id: p.userId, articleId, correct, total, points },
      );
    } else if (p.guestId && isGuestId(p.guestId)) {
      await this.ensureGuest(p.guestId);
      rows = await this.q<{ points: number }>(
        `INSERT INTO quiz_guest_scores ("guestId", "articleId", correct, total, points, "createdAt")
         VALUES (:id, :articleId, :correct, :total, :points, now())
         ON CONFLICT ("guestId", "articleId") DO NOTHING
         RETURNING points`,
        { id: p.guestId.toLowerCase(), articleId, correct, total, points },
      );
    }
    return { awarded: rows.length > 0, points: rows.length ? points : 0 };
  }

  private where(start: Date | null) {
    return start ? 'WHERE "createdAt" >= :start' : '';
  }

  /** Reyting: eng ko'p ball to'plaganlar (teng bo'lsa — avval yetganlar yuqorida) */
  async leaderboard(period: Period, me: Player = {}) {
    const start = periodStart(period);
    const mePid = pidOf(me);
    const [rows, [count]] = await Promise.all([
      this.q<Row>(
        `SELECT pid, MAX(name) AS name, bool_or(guest) AS guest, SUM(points) AS points,
                COUNT(*) FILTER (WHERE total > 0) AS quizzes, SUM(correct) AS correct, SUM(total) AS total
         FROM (${SCORES}) s ${this.where(start)}
         GROUP BY pid
         HAVING SUM(points) > 0
         ORDER BY SUM(points) DESC, MAX("createdAt") ASC
         LIMIT ${TOP}`,
        { start },
      ),
      this.q<{ n: string }>(
        `SELECT COUNT(*) AS n FROM (
           SELECT pid FROM (${SCORES}) s ${this.where(start)}
           GROUP BY pid HAVING SUM(points) > 0
         ) t`,
        { start },
      ),
    ]);
    return {
      period,
      since: start?.toISOString() ?? null,
      participants: Number(count?.n ?? 0),
      top: rows.map((r, i) => ({
        rank: i + 1,
        name: r.guest ? r.name : publicName(r.name),
        guest: Boolean(r.guest),
        points: Number(r.points),
        quizzes: Number(r.quizzes),
        accuracy: Number(r.total)
          ? Math.round((Number(r.correct) / Number(r.total)) * 100)
          : 0,
        me: mePid !== null && r.pid === mePid,
      })),
      me: mePid ? await this.statsFor(me, period) : null,
    };
  }

  /**
   * Berilgan oraliqdagi g'oliblar (from ≤ vaqt < to) — "Haftaning bilimdoni"
   * e'loni uchun. Reytingdagi qoidalar bilan bir xil (adminsiz, 0 ball yo'q).
   */
  async topBetween(from: Date, to: Date, limit = 3) {
    const n = Math.max(1, Math.min(50, Math.floor(limit)));
    const range = 'WHERE "createdAt" >= :from AND "createdAt" < :to';
    const [rows, [count]] = await Promise.all([
      this.q<Row>(
        `SELECT pid, MAX(name) AS name, bool_or(guest) AS guest, SUM(points) AS points,
                COUNT(*) FILTER (WHERE total > 0) AS quizzes, SUM(correct) AS correct, SUM(total) AS total
         FROM (${SCORES}) s ${range}
         GROUP BY pid
         HAVING SUM(points) > 0
         ORDER BY SUM(points) DESC, MAX("createdAt") ASC
         LIMIT ${n}`,
        { from, to },
      ),
      this.q<{ n: string }>(
        `SELECT COUNT(*) AS n FROM (
           SELECT pid FROM (${SCORES}) s ${range}
           GROUP BY pid HAVING SUM(points) > 0
         ) t`,
        { from, to },
      ),
    ]);
    return {
      participants: Number(count?.n ?? 0),
      top: rows.map((r, i) => ({
        rank: i + 1,
        name: r.guest ? r.name : publicName(r.name),
        guest: Boolean(r.guest),
        points: Number(r.points),
        quizzes: Number(r.quizzes),
      })),
    };
  }

  /** Bitta o'yinchi: ball, testlar soni, aniqlik va o'rni (davr bo'yicha) */
  async statsFor(player: Player, period: Period = 'all') {
    const pid = pidOf(player);
    const start = periodStart(period);
    const [mine] = pid
      ? await this.q<Omit<Row, 'pid' | 'name' | 'guest'>>(
          `SELECT COALESCE(SUM(points), 0) AS points, COUNT(*) FILTER (WHERE total > 0) AS quizzes,
                  COALESCE(SUM(correct), 0) AS correct, COALESCE(SUM(total), 0) AS total
           FROM (${SCORES}) s WHERE pid = :pid ${start ? 'AND "createdAt" >= :start' : ''}`,
          { pid, start },
        )
      : [];
    const points = Number(mine?.points ?? 0);
    let rank: number | null = null;
    if (points > 0) {
      const [r] = await this.q<{ n: string }>(
        `SELECT COUNT(*) AS n FROM (
           SELECT pid FROM (${SCORES}) s ${this.where(start)}
           GROUP BY pid HAVING SUM(points) > :points
         ) t`,
        { start, points },
      );
      rank = Number(r?.n ?? 0) + 1;
    }
    const total = Number(mine?.total ?? 0);
    const name =
      player.guestId && !player.userId ? guestName(player.guestId) : null;
    return {
      period,
      points,
      quizzes: Number(mine?.quizzes ?? 0),
      accuracy: total
        ? Math.round((Number(mine?.correct ?? 0) / total) * 100)
        : 0,
      rank,
      ...(name ? { name, guest: true } : {}),
    };
  }

  // ---------- Taklif havolasi: do'st birinchi testini yechsa — +20 ball ----------

  /** O'yinchining taklif kodi (yo'q bo'lsa yaratiladi). Mehmon ID oshkor bo'lmaydi */
  async refCode(player: Player): Promise<string | null> {
    const pid = pidOf(player);
    if (!pid) return null;
    const [have] = await this.q<{ code: string }>(
      'SELECT code FROM referral_codes WHERE pid = :pid',
      { pid },
    );
    if (have) return have.code;
    if (player.guestId) await this.ensureGuest(player.guestId);
    for (let i = 0; i < 5; i++) {
      const code = Array.from(
        { length: REF_LEN },
        () => REF_ALPHABET[randomInt(REF_ALPHABET.length)],
      ).join('');
      const rows = await this.q<{ code: string }>(
        `INSERT INTO referral_codes (code, pid) VALUES (:code, :pid)
         ON CONFLICT DO NOTHING RETURNING code`,
        { code, pid },
      );
      if (rows.length) return rows[0].code;
      const [again] = await this.q<{ code: string }>(
        'SELECT code FROM referral_codes WHERE pid = :pid',
        { pid },
      );
      if (again) return again.code;
    }
    return null;
  }

  /** Taklif kodi, taklif qilinganlar soni va olingan ball */
  async refStats(player: Player) {
    const code = await this.refCode(player);
    const pids = await this.ownPids(player);
    const [r] = pids.length
      ? await this.q<{ n: string }>(
          'SELECT COUNT(*) AS n FROM referrals WHERE "referrerPid" IN (:pids)',
          { pids },
        )
      : [];
    const invited = Number(r?.n ?? 0);
    return { code, invited, points: invited * REF_POINTS, bonus: REF_POINTS };
  }

  /** O'yinchining hamma pid'lari: akkaunt va unga ko'chirilgan mehmon ID'lari */
  private async ownPids(player: Player): Promise<string[]> {
    const pid = pidOf(player);
    if (!pid) return [];
    if (!player.userId) return [pid];
    const guests = await this.q<{ guestId: string }>(
      'SELECT "guestId" FROM quiz_guests WHERE "userId" = :id',
      { id: player.userId },
    );
    return [pid, ...guests.map((g) => `g${g.guestId.toLowerCase()}`)];
  }

  /**
   * Yangi o'yinchi (shu uning BIRINCHI testi) taklif havolasi bilan kelgan
   * bo'lsa — taklif qilganga +20 ball (alohida qator: articleId = -referralId,
   * testlar soniga qo'shilmaydi). O'zini taklif qilib bo'lmaydi; bitta
   * odamga kuniga ko'pi bilan 5 ta taklif bali.
   */
  async creditReferral(code: unknown, referee: Player): Promise<boolean> {
    const c = String(code ?? '').trim().toUpperCase();
    if (!new RegExp(`^[${REF_ALPHABET}]{${REF_LEN}}$`).test(c)) return false;
    const refereePid = pidOf(referee);
    if (!refereePid) return false;
    const [owner] = await this.q<{ pid: string }>(
      'SELECT pid FROM referral_codes WHERE code = :c',
      { c },
    );
    if (!owner) return false;
    // Mehmon taklif qilgan, keyin akkaunt ochgan bo'lsa — ball akkauntga
    let referrer = owner.pid;
    if (referrer.startsWith('g')) {
      const [g] = await this.q<{ userId: number | null }>(
        'SELECT "userId" FROM quiz_guests WHERE "guestId" = :id',
        { id: referrer.slice(1) },
      );
      if (g?.userId) referrer = `u${g.userId}`;
    }
    const mine = await this.ownPids(referee);
    if (mine.includes(referrer) || mine.includes(owner.pid)) return false;
    // Faqat birinchi testi bo'lsa (avvaldan o'ynab yurgan odam "taklif" emas)
    const [cnt] = await this.q<{ n: string }>(
      `SELECT COUNT(*) AS n FROM (${SCORES_ALL}) s WHERE pid IN (:mine) AND total > 0`,
      { mine },
    );
    if (Number(cnt?.n ?? 0) !== 1) return false;
    const [today] = await this.q<{ n: string }>(
      `SELECT COUNT(*) AS n FROM referrals
        WHERE "referrerPid" = :referrer AND "createdAt" > now() - interval '1 day'`,
      { referrer },
    );
    if (Number(today?.n ?? 0) >= REF_DAILY_MAX) return false;
    const ins = await this.q<{ id: number }>(
      `INSERT INTO referrals ("refereePid", "referrerPid") VALUES (:refereePid, :referrer)
       ON CONFLICT ("refereePid") DO NOTHING RETURNING id`,
      { refereePid, referrer },
    );
    if (!ins.length) return false;
    const bonusId = -Number(ins[0].id);
    if (referrer.startsWith('u')) {
      await this.q(
        `INSERT INTO quiz_scores ("userId", "articleId", correct, total, points, "createdAt")
         VALUES (:id, :a, 0, 0, :p, now()) ON CONFLICT DO NOTHING`,
        { id: Number(referrer.slice(1)), a: bonusId, p: REF_POINTS },
      );
    } else {
      await this.q(
        `INSERT INTO quiz_guest_scores ("guestId", "articleId", correct, total, points, "createdAt")
         VALUES (:id, :a, 0, 0, :p, now()) ON CONFLICT DO NOTHING`,
        { id: referrer.slice(1), a: bonusId, p: REF_POINTS },
      );
    }
    return true;
  }

  /** Foydalanuvchi uchun (eski chaqiruvlar) */
  stats(userId: number, period: Period = 'all') {
    return this.statsFor({ userId }, period);
  }

  /** Profil uchun: umumiy, haftalik va oylik ko'rsatkichlar bir yo'la */
  async summary(userId: number) {
    const [all, week, month] = await Promise.all([
      this.stats(userId, 'all'),
      this.stats(userId, 'week'),
      this.stats(userId, 'month'),
    ]);
    return { all, week, month };
  }

  /**
   * Mehmon kirdi/ro'yxatdan o'tdi: uning ballari va tanlovlari akkauntga
   * ko'chiriladi (akkauntda shu test uchun ball bo'lsa — akkauntniki qoladi).
   * Boshqa akkauntga ko'chirilgan mehmon ID qayta ishlatilmaydi.
   */
  async merge(userId: number, guestId: string) {
    if (!isGuestId(guestId)) return { merged: 0, points: 0 };
    const id = guestId.toLowerCase();
    return this.sequelize.transaction(async (transaction) => {
      const opts = { transaction, type: QueryTypes.SELECT as const };
      const [g] = await this.sequelize.query<{ userId: number | null }>(
        'SELECT "userId" FROM quiz_guests WHERE "guestId" = :id FOR UPDATE',
        { ...opts, replacements: { id } },
      );
      if (!g || (g.userId && Number(g.userId) !== userId))
        return { merged: 0, points: 0 };
      const moved = await this.sequelize.query<{ points: number }>(
        `INSERT INTO quiz_scores ("userId", "articleId", correct, total, points, "createdAt")
         SELECT :userId, "articleId", correct, total, points, "createdAt"
         FROM quiz_guest_scores WHERE "guestId" = :id
         ON CONFLICT ("userId", "articleId") DO NOTHING
         RETURNING points`,
        { ...opts, replacements: { id, userId } },
      );
      await this.sequelize.query(
        `INSERT INTO quiz_picks ("userId", "articleId", idx, choice, "createdAt")
         SELECT :userId, "articleId", idx, choice, "createdAt"
         FROM quiz_guest_picks WHERE "guestId" = :id
         ON CONFLICT ("userId", "articleId", idx) DO NOTHING`,
        { transaction, replacements: { id, userId } },
      );
      await this.sequelize.query(
        'UPDATE quiz_guests SET "userId" = :userId, "mergedAt" = now() WHERE "guestId" = :id',
        { transaction, replacements: { id, userId } },
      );
      await this.sequelize.query(
        'DELETE FROM quiz_guest_scores WHERE "guestId" = :id',
        { transaction, replacements: { id } },
      );
      await this.sequelize.query(
        'DELETE FROM quiz_guest_picks WHERE "guestId" = :id',
        { transaction, replacements: { id } },
      );
      return {
        merged: moved.length,
        points: moved.reduce((n, r) => n + Number(r.points), 0),
      };
    });
  }
}
