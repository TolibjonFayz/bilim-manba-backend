import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { randomInt } from 'crypto';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { isGuestId } from '../quiz/quiz-guests';
import {
  Player,
  publicName,
  QuizPointsService,
} from '../quiz/quiz-points.service';
import { publicQuiz, QuizService } from '../quiz/quiz.service';

// O'xshash belgilarsiz (0/O, 1/I/L) — o'quvchi doskadan ko'chirib yozsa ham adashmasin
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LEN = 6;
const MAX_CLASSES = 300; // bitta o'qituvchiga
const MAX_RESULTS = 200; // bitta sinf havolasiga

export const isClassCode = (v: unknown): v is string =>
  typeof v === 'string' && new RegExp(`^[${ALPHABET}]{${CODE_LEN}}$`).test(v);

export function newClassCode(rand = randomInt) {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += ALPHABET[rand(ALPHABET.length)];
  return s;
}

/** Ism: bo'shliqlar qisqaradi, boshqaruv belgilari olib tashlanadi */
const cleanName = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

type ClassRow = {
  id: number;
  code: string;
  ownerId: number;
  articleId: number;
  name: string;
  createdAt: string;
};

/**
 * "Sinf bilan test": o'qituvchi (kirgan foydalanuvchi) maqola testidan sinfi
 * uchun havola yaratadi (bilimmanba.uz/sinf/ABC123). O'quvchilar ro'yxatdan
 * o'tmasdan, ismini yozib yechadi; javoblar faqat hammasi yuborilgach
 * tekshiriladi (savol-savol to'g'ri javob ko'rsatilmaydi). Natijalarni faqat
 * o'qituvchi (va admin) ko'radi: har o'quvchi bali, o'rtacha, savollar bo'yicha.
 * O'quvchi ham ball oladi (mehmon taxallusi bilan reytingga tushadi).
 */
@Injectable()
export class ClassQuizService {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly quiz: QuizService,
    private readonly points: QuizPointsService,
  ) {}

  private q<T extends object>(sql: string, replacements: Record<string, unknown> = {}) {
    return this.sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });
  }

  private async byCode(code: string): Promise<ClassRow> {
    const c = String(code ?? '').toUpperCase();
    if (!isClassCode(c)) throw new NotFoundException('Sinf havolasi topilmadi');
    const [row] = await this.q<ClassRow>(
      'SELECT id, code, "ownerId", "articleId", name, "createdAt" FROM class_quizzes WHERE code = :c',
      { c },
    );
    if (!row) throw new NotFoundException('Sinf havolasi topilmadi');
    return row;
  }

  private async questions(articleId: number) {
    const list = await this.quiz.forArticle(articleId);
    if (!list) throw new BadRequestException("Bu maqolada hali test yo'q");
    return list;
  }

  private async ownerOrAdmin(row: ClassRow, user: { userId: number; role?: string }) {
    if (row.ownerId !== user.userId && user.role !== 'admin')
      throw new ForbiddenException('Bu sinf natijalari sizniki emas');
  }

  // ---------- O'qituvchi ----------

  async create(ownerId: number, body: { slug?: unknown; name?: unknown }) {
    const slug = String(body?.slug ?? '').slice(0, 300);
    const name = cleanName(body?.name, 80);
    if (name.length < 1) throw new BadRequestException('Sinf nomini yozing (masalan, 7-B)');
    const [a] = await this.q<{ id: number; title: string }>(
      `SELECT id, title FROM articles WHERE slug = :slug AND status = 'published'`,
      { slug },
    );
    if (!a) throw new NotFoundException('Maqola topilmadi');
    await this.questions(a.id);
    const [{ n }] = await this.q<{ n: string }>(
      'SELECT COUNT(*) AS n FROM class_quizzes WHERE "ownerId" = :ownerId',
      { ownerId },
    );
    if (Number(n) >= MAX_CLASSES)
      throw new BadRequestException(
        `Ko'pi bilan ${MAX_CLASSES} ta sinf havolasi — eskilarini o'chiring`,
      );
    // Tasodifiy kod; to'qnashsa (juda kam) — qayta
    for (let i = 0; i < 5; i++) {
      const code = newClassCode();
      const rows = await this.q<{ code: string }>(
        `INSERT INTO class_quizzes (code, "ownerId", "articleId", name)
         VALUES (:code, :ownerId, :articleId, :name)
         ON CONFLICT (code) DO NOTHING RETURNING code`,
        { code, ownerId, articleId: a.id, name },
      );
      if (rows.length) return { code, name, article: a.title };
    }
    throw new BadRequestException('Havola yaratilmadi, qayta urinib ko\'ring');
  }

  async mine(ownerId: number) {
    const rows = await this.q<any>(
      `SELECT c.code, c.name, c."createdAt", a.title, a.slug,
              COUNT(r.id) AS students,
              COALESCE(ROUND(AVG(r.correct::numeric * 100 / NULLIF(r.total, 0))), 0) AS avg
         FROM class_quizzes c
         JOIN articles a ON a.id = c."articleId"
         LEFT JOIN class_quiz_results r ON r."classId" = c.id
        WHERE c."ownerId" = :ownerId
        GROUP BY c.id, a.title, a.slug
        ORDER BY c."createdAt" DESC
        LIMIT 200`,
      { ownerId },
    );
    return rows.map((r) => ({
      code: r.code,
      name: r.name,
      createdAt: r.createdAt,
      article: { title: r.title, slug: r.slug },
      students: Number(r.students),
      avg: Number(r.avg),
    }));
  }

  async results(code: string, user: { userId: number; role?: string }) {
    const c = await this.byCode(code);
    await this.ownerOrAdmin(c, user);
    const questions = await this.quiz.forArticle(c.articleId);
    const [a] = await this.q<{ title: string; slug: string }>(
      'SELECT title, slug FROM articles WHERE id = :id',
      { id: c.articleId },
    );
    const rows = await this.q<any>(
      `SELECT student, answers, correct, total, "createdAt" FROM class_quiz_results
        WHERE "classId" = :id ORDER BY correct DESC, "createdAt" ASC`,
      { id: c.id },
    );
    const n = questions?.length ?? 0;
    const right = new Array(n).fill(0);
    const list = rows.map((r) => {
      const ans: number[] = typeof r.answers === 'string' ? JSON.parse(r.answers) : r.answers;
      ans.forEach((v, i) => {
        if (questions?.[i] && questions[i].answer === v) right[i]++;
      });
      return {
        student: r.student,
        correct: Number(r.correct),
        total: Number(r.total),
        percent: r.total ? Math.round((r.correct * 100) / r.total) : 0,
        answers: ans,
        createdAt: r.createdAt,
      };
    });
    return {
      code: c.code,
      name: c.name,
      createdAt: c.createdAt,
      article: a ?? null,
      students: list.length,
      // "Mening sinflarim" bilan bir xil: aniq foizlar o'rtachasi, keyin yaxlitlanadi
      avg: list.length
        ? Math.round(
            list.reduce((s, r) => s + (r.total ? (r.correct * 100) / r.total : 0), 0) /
              list.length,
          )
        : 0,
      // O'qituvchi javoblarni ko'radi: qaysi savol sinfga qiyin bo'ldi
      questions: (questions ?? []).map((q, i) => ({
        q: q.q,
        options: q.options,
        answer: q.answer,
        explain: q.explain,
        rightPercent: list.length ? Math.round((right[i] * 100) / list.length) : 0,
      })),
      results: list,
    };
  }

  async remove(code: string, user: { userId: number; role?: string }) {
    const c = await this.byCode(code);
    await this.ownerOrAdmin(c, user);
    await this.sequelize.query('DELETE FROM class_quiz_results WHERE "classId" = :id', {
      replacements: { id: c.id },
    });
    await this.sequelize.query('DELETE FROM class_quizzes WHERE id = :id', {
      replacements: { id: c.id },
    });
    return { deleted: true };
  }

  // ---------- O'quvchi ----------

  /** O'quvchi sahifasi: sinf, o'qituvchi, maqola va savollar (javobsiz) */
  async publicInfo(code: string) {
    const c = await this.byCode(code);
    const [a] = await this.q<any>(
      `SELECT a.title, a.slug, a.excerpt, a."coverImage", u."fullName" AS teacher
         FROM articles a, users u WHERE a.id = :articleId AND u.id = :ownerId`,
      { articleId: c.articleId, ownerId: c.ownerId },
    );
    if (!a) throw new NotFoundException('Sinf havolasi topilmadi');
    return {
      code: c.code,
      name: c.name,
      teacher: publicName(a.teacher),
      article: { title: a.title, slug: a.slug, excerpt: a.excerpt, coverImage: a.coverImage },
      questions: publicQuiz(await this.questions(c.articleId)),
    };
  }

  /**
   * Hamma javoblar birdaniga tekshiriladi. Bitta qurilmadan bitta urinish
   * (qayta yuborilsa — birinchi natija qaytadi). Ball ham beriladi.
   */
  async submit(
    code: string,
    body: { student?: unknown; device?: unknown; answers?: unknown },
    userId?: number,
  ) {
    const c = await this.byCode(code);
    const questions = await this.questions(c.articleId);
    const student = cleanName(body?.student, 60);
    if (student.length < 2) throw new BadRequestException('Ism va familiyangizni yozing');
    const device = String(body?.device ?? '').toLowerCase();
    if (!isGuestId(device)) throw new BadRequestException("Brauzer aniqlanmadi — sahifani yangilang");
    const answers = Array.isArray(body?.answers) ? body.answers.map(Number) : [];
    if (
      answers.length !== questions.length ||
      answers.some((v) => !Number.isInteger(v) || v < 0 || v > 3)
    )
      throw new BadRequestException('Hamma savollarga javob bering');

    const correct = answers.filter((v, i) => questions[i].answer === v).length;
    const review = questions.map((q) => ({ answer: q.answer, explain: q.explain }));

    const [{ n }] = await this.q<{ n: string }>(
      'SELECT COUNT(*) AS n FROM class_quiz_results WHERE "classId" = :id',
      { id: c.id },
    );
    const [prev] = await this.q<any>(
      'SELECT student, answers, correct, total FROM class_quiz_results WHERE "classId" = :id AND device = :device',
      { id: c.id, device },
    );
    if (prev) {
      // Bir qurilmadan ikkinchi urinish — birinchi natija o'zgarmaydi
      return {
        already: true,
        student: prev.student,
        correct: Number(prev.correct),
        total: Number(prev.total),
        answers: typeof prev.answers === 'string' ? JSON.parse(prev.answers) : prev.answers,
        review,
      };
    }
    if (Number(n) >= MAX_RESULTS)
      throw new BadRequestException("Bu havola to'ldi — o'qituvchingizdan yangisini so'rang");

    const rows = await this.q<{ id: number }>(
      `INSERT INTO class_quiz_results ("classId", student, device, answers, correct, total)
       VALUES (:id, :student, :device, CAST(:answers AS JSONB), :correct, :total)
       ON CONFLICT ("classId", device) DO NOTHING RETURNING id`,
      {
        id: c.id,
        student,
        device,
        answers: JSON.stringify(answers),
        correct,
        total: questions.length,
      },
    );
    let points = 0;
    if (rows.length) {
      const player: Player = userId ? { userId } : { guestId: device };
      points = (await this.points.award(player, c.articleId, correct, questions.length)).points;
    }
    return { already: false, student, correct, total: questions.length, answers, review, points };
  }
}
