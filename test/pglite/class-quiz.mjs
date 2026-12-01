// "Haftaning bilimdoni" (kanal e'loni) va "Sinf bilan test" (o'qituvchi havolasi) — PGlite
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";

const BE = fileURLToPath(new URL("../../", import.meta.url));
process.chdir(BE);
const require = createRequire(BE + "package.json");
require("reflect-metadata");
const { Test } = require("@nestjs/testing");
const { SequelizeModule } = require("@nestjs/sequelize");
const { ConfigModule } = require("@nestjs/config");
const { DatabaseModule } = require(BE + "dist/database/database.module");
const { AdminModule } = require(BE + "dist/admin/admin.module");
const { AdminService } = require(BE + "dist/admin/admin.service");
const { ArticlesModule } = require(BE + "dist/articles/articles.module");
const { ClassQuizModule } = require(BE + "dist/class-quiz/class-quiz.module");
const { ClassQuizService, isClassCode, newClassCode } = require(BE + "dist/class-quiz/class-quiz.service");
const { ClassQuizController } = require(BE + "dist/class-quiz/class-quiz.controller");
const { WeeklyChampionService, weekRangeLabel, lastWeek } = require(BE + "dist/publishing/weekly-champion.service");
const { TelegramService } = require(BE + "dist/publishing/telegram.service");
const { AdminAlertService } = require(BE + "dist/publishing/admin-alert.service");
const { QuizPointsService } = require(BE + "dist/quiz/quiz-points.service");
const { QuizService } = require(BE + "dist/quiz/quiz.service");
const { DraftsService } = require(BE + "dist/drafts/drafts.service");
const { ChannelQuizService } = require(BE + "dist/publishing/channel-quiz.service");
const { DigestService } = require(BE + "dist/publishing/digest.service");
const { AudioService } = require(BE + "dist/audio/audio.service");
const { VideoService } = require(BE + "dist/video/video.service");

let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) fails++; };
const throws = async (fn, re) => { try { await fn(); return false; } catch (e) { return re.test(String(e?.message ?? e)) ? e : false; } };

// ---------- 1) Sof funksiyalar ----------
// 2026-12-07 dushanba 10:30 Toshkent = 05:30 UTC → o'tgan hafta 30-noyabr – 6-dekabr
const mon = new Date(Date.UTC(2026, 11, 7, 5, 30));
const lw = lastWeek(mon);
check("lastWeek: o'tgan dushanba 00:00 → shu dushanba 00:00 (Toshkent)", lw.from.toISOString() === "2026-11-29T19:00:00.000Z" && lw.to.toISOString() === "2026-12-06T19:00:00.000Z", `${lw.from.toISOString()} ${lw.to.toISOString()}`);
check("weekRangeLabel: ikki oy — '30-noyabr – 6-dekabr'", weekRangeLabel(lw.from, lw.to) === "30-noyabr – 6-dekabr", weekRangeLabel(lw.from, lw.to));
const lw2 = lastWeek(new Date(Date.UTC(2026, 10, 30, 6)));
check("weekRangeLabel: bir oy — '23–29-noyabr'", weekRangeLabel(lw2.from, lw2.to) === "23–29-noyabr", weekRangeLabel(lw2.from, lw2.to));
const codes = Array.from({ length: 200 }, () => newClassCode());
check("sinf kodi: 6 belgi, chalkash belgilarsiz (0 O 1 I L yo'q)", codes.every(isClassCode) && !codes.join("").match(/[01OIL]/) && !isClassCode("abc123") && !isClassCode("ABCDE") && !isClassCode("ABCDE0"));

// ---------- 2) Nest + PGlite ----------
const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 5571, host: "127.0.0.1" });
await server.start();
const mod = await Test.createTestingModule({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHANNEL_ID: "@kanal" })] }),
    SequelizeModule.forRoot({ dialect: "postgres", host: "127.0.0.1", port: 5571, username: "postgres", password: "postgres", database: "postgres", autoLoadModels: true, synchronize: true, logging: false, pool: { max: 1 } }),
    DatabaseModule, ArticlesModule, AdminModule, ClassQuizModule,
  ],
}).compile();
const app = mod.createNestApplication({ logger: ["error"] });
await app.init();
for (const S of [QuizService, DraftsService, ChannelQuizService, DigestService, AudioService, VideoService, WeeklyChampionService]) clearTimeout(app.get(S).timer);
await new Promise((r) => setTimeout(r, 400));

const champ = app.get(WeeklyChampionService);
const points = app.get(QuizPointsService);
const classes = app.get(ClassQuizService);
const ctrl = app.get(ClassQuizController);
check("bitta QuizPointsService (champion, sinf, reyting)", champ.points === points && classes.points === points);
const tg = app.get(TelegramService);
const tgCalls = [];
tg.call = async (method, body) => { tgCalls.push({ method, body }); return { ok: true }; };
const alerts = app.get(AdminAlertService);
const adminMsgs = [];
alerts.send = async (html, button) => { adminMsgs.push({ html, button }); return true; };

const admin = app.get(AdminService);
const cat = await admin.createCategory({ name: "Fan", slug: "Fan" });
const mkUser = async (name, role = "user") => (await db.query(`INSERT INTO users ("fullName", email, password, role, "createdAt", "updatedAt") VALUES ($1, $2, 'x', $3, now(), now()) RETURNING id`, [name, `${name.replace(/\W/g, "")}@t.uz`, role])).rows[0].id;
const adminId = await mkUser("Admin Bek", "admin");
const teacher = await mkUser("Malika Usmonova"), other = await mkUser("Begona Odam");
const ali = await mkUser("Ali Valiyev"), vali = await mkUser("Vali Karimov");
const mk = (slug) => admin.createArticle({ title: `Maqola ${slug}`, slug, categoryId: cat.id, type: "free", status: "published", content: "https://r2.example/x.json", excerpt: "Tavsif" });
const A = await mk("a"), B = await mk("b"), NOQUIZ = await mk("testsiz");
const QS = [
  { q: "1?", options: ["a", "b", "c", "d"], answer: 0, explain: "Birinchi izoh" },
  { q: "2?", options: ["a", "b", "c", "d"], answer: 2, explain: "" },
  { q: "3?", options: ["a", "b", "c", "d"], answer: 3, explain: "" },
];
for (const a of [A, B]) await db.query(`INSERT INTO article_quizzes ("articleId", questions) VALUES ($1, $2)`, [a.id, JSON.stringify(QS)]);

// Maqola chop etilganda kanalga post ketadi — bu yerda faqat keyingi chaqiriqlar sanaladi
tgCalls.length = 0; adminMsgs.length = 0;

// ---------- 3) Haftaning bilimdoni ----------
// O'tgan hafta (30-noyabr – 6-dekabr) va shu hafta ballari
const inLast = "2026-12-03T10:00:00Z", inThis = "2026-12-07T04:00:00Z", older = "2026-11-25T10:00:00Z";
const score = (uid, aid, pts, at) => db.query(`INSERT INTO quiz_scores ("userId", "articleId", correct, total, points, "createdAt") VALUES ($1, $2, 3, 3, $3, $4)`, [uid, aid, pts, at]);
await score(ali, A.id, 40, inLast); await score(ali, B.id, 20, inLast);
await score(vali, A.id, 40, inLast);
await score(adminId, A.id, 40, inLast); // admin hisobga olinmaydi
await score(vali, B.id, 40, inThis); // shu hafta — o'tgan haftaga kirmaydi
await score(teacher, A.id, 40, older); // undan oldingi hafta
const gid = randomUUID();
await points.award({ guestId: gid }, A.id, 2, 3);
await db.query(`UPDATE quiz_guest_scores SET "createdAt" = $1`, [inLast]);

const c1 = await champ.compose(mon);
check("compose: o'tgan hafta TOP — Ali 60, Vali 40, mehmon 20; admin yo'q", c1.participants === 3 && c1.top.map((t) => t.points).join() === "60,40,20" && c1.top[0].name === "Ali V." && c1.top[2].guest === true, JSON.stringify(c1.top));
check("compose: matnda medallar, sana oralig'i, 'Yana' qatori yo'q (3 kishi)", /🥇 <b>Ali V\.<\/b> — 60 ball \(2 ta test\)/.test(c1.text) && /🥈/.test(c1.text) && /🥉/.test(c1.text) && /30-noyabr – 6-dekabr/.test(c1.text) && !/Yana/.test(c1.text), c1.text);

check("yakshanba — yuborilmaydi", (await champ.runIfDue(new Date(Date.UTC(2026, 11, 6, 8)))) === "skipped" && tgCalls.length === 0);
check("dushanba 09:00 — hali erta", (await champ.runIfDue(new Date(Date.UTC(2026, 11, 7, 4)))) === "skipped" && tgCalls.length === 0);
check("dushanba 10:30 — kanalga yuborildi", (await champ.runIfDue(mon)) === "sent" && tgCalls.length === 1);
const m = tgCalls[0]?.body;
check("xabar: kanal, HTML, 2 tugma (reyting + yangi test, utm=champion)", m?.chat_id === "@kanal" && m.parse_mode === "HTML" && m.reply_markup.inline_keyboard.length === 2 && m.reply_markup.inline_keyboard[0][0].url === "https://bilimmanba.uz/reyting?utm_source=telegram&utm_medium=champion" && /\/articles\/(a|b)\?utm_source=telegram&utm_medium=champion$/.test(m.reply_markup.inline_keyboard[1][0].url), JSON.stringify(m?.reply_markup));
check("shu hafta qayta yuborilmaydi (dushanba kechqurun, seshanba)", (await champ.runIfDue(new Date(Date.UTC(2026, 11, 7, 14)))) === "skipped" && (await champ.runIfDue(new Date(Date.UTC(2026, 11, 8, 6)))) === "skipped" && tgCalls.length === 1);
let st = await champ.status(mon);
check("status: oxirgi natija — yuborildi, g'olib Ali V.", st.enabled && st.last?.sent === true && st.last.winner === "Ali V." && st.last.participants === 3, JSON.stringify(st.last));
// Server dushanba o'chib qolgan: seshanba yetkaziladi; chorshanba — yo'q
const tue = new Date(Date.UTC(2026, 11, 22, 3)); // 22-dekabr seshanba 08:00 Toshkent (o'tgan hafta 14–20-dekabr bo'sh)
check("bo'sh hafta: qatnashchi yo'q → kanalga chiqmaydi ('empty')", (await champ.runIfDue(tue)) === "empty" && tgCalls.length === 1 && (await champ.status(tue)).last?.reason === "Qatnashchi yo'q");
await db.query(`DELETE FROM app_settings WHERE key = 'champion_last'`);
check("chorshanba — kechikkan e'lon yuborilmaydi", (await champ.runIfDue(new Date(Date.UTC(2026, 11, 23, 6)))) === "skipped");
st = await champ.update({ enabled: false });
check("o'chirilgan — yuborilmaydi", st.enabled === false && (await champ.runIfDue(mon)) === "skipped");
await champ.update({ enabled: true });
const pv = await champ.previewToAdmin(mon);
check("sinov: adminning shaxsiy chatiga (kanalga emas)", pv.sent && adminMsgs.length === 1 && /Sinov/.test(adminMsgs[0].html) && /Ali V\./.test(adminMsgs[0].html) && tgCalls.length === 1);
const pv2 = await champ.previewToAdmin(tue);
check("sinov: qatnashchi yo'q bo'lsa ham tushunarli xabar", pv2.participants === 0 && /hali qatnashchi yo'q/.test(adminMsgs[1].html));

// ---------- 4) Sinf bilan test ----------
const u = (id, role = "user") => ({ user: { userId: id, role } });
check("yaratish: nomsiz → xato", !!(await throws(() => ctrl.create({ slug: "a", name: "  " }, u(teacher)), /Sinf nomini/)));
check("yaratish: testsiz maqola → xato", !!(await throws(() => ctrl.create({ slug: "testsiz", name: "7-B" }, u(teacher)), /test yo'q/)));
check("yaratish: yo'q maqola → xato", !!(await throws(() => ctrl.create({ slug: "yoq", name: "7-B" }, u(teacher)), /topilmadi/)));
const cls = await ctrl.create({ slug: "a", name: "  7-B   sinf <b>" }, u(teacher));
check("yaratish: kod, nom tozalangan (HTML belgilarsiz)", isClassCode(cls.code) && cls.name === "7-B sinf b" && cls.article === "Maqola a", JSON.stringify(cls));

const info = await ctrl.info(cls.code.toLowerCase());
check("o'quvchi sahifasi: kod kichik harf bilan ham ochiladi; o'qituvchi 'Malika U.'; savollar javobsiz", info.code === cls.code && info.teacher === "Malika U." && info.questions.length === 3 && info.questions.every((q) => q.answer === undefined && q.explain === undefined) && info.article.slug === "a", JSON.stringify(info).slice(0, 200));
check("noto'g'ri kod → topilmadi", !!(await throws(() => ctrl.info("ZZZZZZ"), /topilmadi/)) && !!(await throws(() => ctrl.info("../etc"), /topilmadi/)));

const dev1 = randomUUID(), dev2 = randomUUID(), dev3 = randomUUID();
const sub = (body, userId) => ctrl.submit(cls.code, body, { user: userId ? { userId } : undefined });
check("yuborish: ismsiz → xato", !!(await throws(() => sub({ student: "A", device: dev1, answers: [0, 2, 3] }), /Ism/)));
check("yuborish: qurilma ID'siz → xato", !!(await throws(() => sub({ student: "Aziz", device: "x", answers: [0, 2, 3] }), /Brauzer/)));
check("yuborish: javoblar to'liq emas → xato", !!(await throws(() => sub({ student: "Aziz", device: dev1, answers: [0, 2] }), /Hamma savollarga/)) && !!(await throws(() => sub({ student: "Aziz", device: dev1, answers: [0, 2, 9] }), /Hamma savollarga/)));
const r1 = await sub({ student: "Aziz Rahimov", device: dev1, answers: [0, 2, 3] });
check("yuborish: 3/3, to'g'ri javoblar va izoh qaytadi, ball (40) berildi", r1.correct === 3 && r1.total === 3 && !r1.already && r1.review[0].answer === 0 && r1.review[0].explain === "Birinchi izoh" && r1.points === 40, JSON.stringify(r1));
const r1b = await sub({ student: "Boshqa ism", device: dev1, answers: [1, 1, 1] });
check("bir qurilmadan ikkinchi urinish — birinchi natija qaytadi", r1b.already && r1b.correct === 3 && r1b.student === "Aziz Rahimov");
const r2 = await sub({ student: "Dilnoza", device: dev2, answers: [0, 1, 1] });
const r3 = await sub({ student: "Kirgan O'quvchi", device: dev3, answers: [1, 1, 3] }, ali);
check("yuborish: 1/3 → 10 ball; kirgan o'quvchi bu testdan avval ball olgan → 0", r2.correct === 1 && r3.correct === 1 && r2.points === 10 && r3.points === 0, `${r2.points} ${r3.points}`);
const guestBoard = await points.leaderboard("all", { guestId: dev1 });
check("o'quvchi mehmon sifatida reytingga tushdi", guestBoard.me?.points === 40, JSON.stringify(guestBoard.me));

check("natijalar: begona foydalanuvchi ko'ra olmaydi", !!(await throws(() => ctrl.results(cls.code, u(other)), /sizniki emas/)));
const res = await ctrl.results(cls.code, u(teacher));
check("natijalar: 3 o'quvchi, eng yuqori birinchi, o'rtacha 56%", res.students === 3 && res.results[0].student === "Aziz Rahimov" && res.results[0].percent === 100 && res.avg === 56, JSON.stringify({ avg: res.avg, r: res.results.map((x) => x.student + ":" + x.percent) }));
check("natijalar: savollar to'g'ri javob bilan, har savol bo'yicha foiz (1: 67%, 2: 33%, 3: 67%)", res.questions.map((q) => q.rightPercent).join() === "67,33,67" && res.questions[0].answer === 0, res.questions.map((q) => q.rightPercent).join());
const resAdmin = await ctrl.results(cls.code, u(adminId, "admin"));
check("natijalar: admin ham ko'ra oladi", resAdmin.students === 3);

await ctrl.create({ slug: "b", name: "8-A" }, u(teacher));
const mine = await ctrl.mine(u(teacher));
check("mening sinflarim: 2 ta, eng yangisi birinchi, o'quvchilar soni va o'rtacha", mine.length === 2 && mine[0].name === "8-A" && mine[1].students === 3 && mine[1].avg === res.avg && mine[1].article.slug === "a", JSON.stringify(mine));
check("begona foydalanuvchida sinf yo'q", (await ctrl.mine(u(other))).length === 0);

check("o'chirish: begona — taqiq", !!(await throws(() => ctrl.remove(cls.code, u(other)), /sizniki emas/)));
const del = await ctrl.remove(cls.code, u(teacher));
const left = (await db.query(`SELECT count(*)::int n FROM class_quiz_results`)).rows[0].n;
check("o'chirish: sinf va natijalari o'chdi", del.deleted && left === 0 && !!(await throws(() => ctrl.info(cls.code), /topilmadi/)));

await app.close(); await server.stop(); await db.close();
console.log(fails ? `\n${fails} ta test YIQILDI` : "\nHAMMASI O'TDI");
process.exit(fails ? 1 : 0);
