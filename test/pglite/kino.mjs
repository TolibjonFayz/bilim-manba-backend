// Kino: navbatdagi filmlar har kuni bittadan (18:00 da avtomatik chop etiladi)
// va navbat bo'sh bo'lsa haftasiga kamida bitta kino maqola
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const BE = fileURLToPath(new URL("../../", import.meta.url));
process.chdir(BE);
const require = createRequire(BE + "package.json");
require("reflect-metadata");
const { Test } = require("@nestjs/testing");
const { SequelizeModule } = require("@nestjs/sequelize");
const { ConfigModule } = require("@nestjs/config");
const { BadRequestException } = require("@nestjs/common");
const { AdminModule } = require(BE + "dist/admin/admin.module");
const { AdminService } = require(BE + "dist/admin/admin.service");
const { ArticlesModule } = require(BE + "dist/articles/articles.module");
const { DatabaseModule } = require(BE + "dist/database/database.module");
const { DraftsService, KINO_START_TOPICS, SPORT_START_TOPICS } = require(BE + "dist/drafts/drafts.service");
const { QuizService } = require(BE + "dist/quiz/quiz.service");

let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) fails++; };

const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 5508, host: "127.0.0.1" });
await server.start();
const mod = await Test.createTestingModule({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({})] }),
    SequelizeModule.forRoot({ dialect: "postgres", host: "127.0.0.1", port: 5508, username: "postgres", password: "postgres", database: "postgres", autoLoadModels: true, synchronize: true, logging: false, pool: { max: 1 } }),
    DatabaseModule, AdminModule, ArticlesModule,
  ],
}).compile();
const app = mod.createNestApplication({ logger: ["error"] });
await app.init();
const admin = app.get(AdminService), drafts = app.get(DraftsService);
clearTimeout(app.get(QuizService).timer); clearTimeout(drafts.timer);
await new Promise((r) => setTimeout(r, 500));

// Toshkent vaqti → Date
const T = (day, hh, mm = 0) => new Date(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:00`);

// --- Chop etish vaqti ---
check("chop etish: ertalab yozilsa — 18:00", DraftsService.kinoPublishAt(T("2026-11-13", 10)).getTime() === T("2026-11-13", 18).getTime());
check("chop etish: 19:00 da yozilsa — 30 daqiqadan keyin", DraftsService.kinoPublishAt(T("2026-11-13", 19)).getTime() === T("2026-11-13", 19, 30).getTime());
check("boshlang'ich ro'yxat: 5 ta film, Odyssey birinchi", KINO_START_TOPICS.length === 5 && /Odyssey/.test(KINO_START_TOPICS[0]) && /Doctor_Strange/.test(KINO_START_TOPICS[4]));

// --- Navbat ---
await db.query(`INSERT INTO app_settings (key, value) VALUES ('kino_queue', '["Coco (2017 film)"]')`);
await drafts.kinoKickoffOnce();
await drafts.kinoKickoffOnce();
let st = await drafts.getKinoSettings();
check("kickoff: 5 film boshida, eskisi oxirida, takrorlanmaydi", st.queue.length === 6 && st.queue[0] === KINO_START_TOPICS[0] && st.queue[5] === "Coco (2017 film)", JSON.stringify(st.queue));
check("Kino bo'limi yo'q — o'tkazib yuboriladi", st.hasCategory === false && (drafts.llmOverride = { name: "fake", sourceBudget: 30000, json: async () => "{}" }) && (await drafts.runKinoIfDue(T("2026-11-13", 10))) === "skipped");

const kino = await admin.createCategory({ name: "Kino", slug: "Kino" });
const other = await admin.createCategory({ name: "Tarix", slug: "Tarix" });
await db.query(`INSERT INTO users ("fullName", email, password, role, "createdAt", "updatedAt") VALUES ('Admin','a@b.c','x','admin',now(),now())`);

// Soxta yozuvchi va xabarlar
const calls = []; let fail = null; let n = 0;
drafts.generate = async (opts) => {
  calls.push(opts);
  if (fail) throw fail;
  n++;
  return admin.createArticle({ title: `Film maqolasi ${n}`, slug: `film-${n}`, categoryId: opts.categoryId ?? other.id, type: "free", status: "draft", content: "https://r2.example/x.json", excerpt: "x" });
};
const alerts = []; drafts.alerts.send = async (text) => { alerts.push(text); return true; };
const failed = []; drafts.alerts.draftFailed = async (e, t) => { failed.push([e, t]); return true; };
let refreshed = 0; drafts.publishing.refreshSchedule = async () => { refreshed++; };

check("05:00 da — hali erta", (await drafts.runKinoIfDue(T("2026-11-13", 5))) === "skipped" && calls.length === 0);

const refreshedBefore = refreshed;
let r = await drafts.runKinoIfDue(T("2026-11-13", 10));
let art = (await db.query(`SELECT * FROM articles WHERE slug='film-1'`)).rows[0];
check("1-kun: Odyssey yozildi", r === "done" && calls[0].topic === KINO_START_TOPICS[0] && calls[0].skipCheck === true && calls[0].categoryId === kino.id, JSON.stringify(calls[0]));
check("1-kun: 18:00 ga rejalashtirildi, qoralama", art.status === "draft" && new Date(art.scheduledAt).getTime() === T("2026-11-13", 18).getTime(), String(art.scheduledAt));
check("1-kun: chop etish taymeri yangilandi", refreshed > refreshedBefore);
check("1-kun: admin'ga xabar (vaqti bilan)", alerts.length === 1 && alerts[0].includes("18:00") && alerts[0].includes("Film maqolasi 1"));
st = await drafts.getKinoSettings();
check("1-kun: navbatdan olib tashlandi (5 qoldi)", st.queue.length === 5 && st.queue[0] === KINO_START_TOPICS[1]);
check("1-kun: o'sha kuni qayta yozilmaydi", (await drafts.runKinoIfDue(T("2026-11-13", 15))) === "skipped" && calls.length === 1);

r = await drafts.runKinoIfDue(T("2026-11-14", 7));
check("2-kun: Spider-Man", r === "done" && calls[1].topic === KINO_START_TOPICS[1]);

// Xato: Wikipedia'da yo'q → navbatdan chiqadi, keyingi kun keyingisi
fail = new BadRequestException("topilmadi");
r = await drafts.runKinoIfDue(T("2026-11-15", 7));
st = await drafts.getKinoSettings();
check("3-kun xato: failed, mavzu olib tashlandi, xato saqlandi", r === "failed" && st.queue[0] === KINO_START_TOPICS[3] && /topilmadi/.test(st.lastError) && failed.length === 1, JSON.stringify(st.queue));
fail = null;

// Tarmoq xatosi — mavzu qoladi
fail = new Error("Gemini 503");
r = await drafts.runKinoIfDue(T("2026-11-16", 7));
st = await drafts.getKinoSettings();
check("4-kun tarmoq xatosi: mavzu navbatda qoladi", r === "failed" && st.queue[0] === KINO_START_TOPICS[3]);
fail = null;

// O'chirib qo'yilsa
await drafts.updateKinoSettings({ daily: false });
check("o'chirilgan: yozilmaydi", (await drafts.runKinoIfDue(T("2026-11-17", 7))) === "skipped");
await drafts.updateKinoSettings({ daily: true });

// Navbat bo'sh — qo'shimcha kino YO'Q; haftalik kino oddiy kunlik maqola o'rnida yoziladi
await drafts.updateKinoSettings({ queue: ["Coco (2017 film)"] });
await db.query(`UPDATE articles SET "createdAt" = '2026-11-01T10:00:00Z' WHERE "categoryId" = $1`, [kino.id]);
check("navbatda film bor — haftalik kino kerak emas", (await drafts.weeklyKinoDue(T("2026-11-20", 10))) === null);
await drafts.updateKinoSettings({ queue: [] });
const before = calls.length;
check("navbat bo'sh — qo'shimcha kino yozilmaydi (kino eski bo'lsa ham)", (await drafts.runKinoIfDue(T("2026-11-20", 10))) === "skipped" && calls.length === before);
await db.query(`UPDATE articles SET "createdAt" = '2026-11-15T10:00:00Z' WHERE "categoryId" = $1`, [kino.id]);
check("haftalik: oxirgi kino 4 kun oldin — hali kerak emas", (await drafts.weeklyKinoDue(T("2026-11-19", 10))) === null);
await db.query(`UPDATE articles SET "createdAt" = '2026-11-12T10:00:00Z' WHERE "categoryId" = $1`, [kino.id]);
check("haftalik: 8 kun kino yo'q — Kino bo'limi", (await drafts.weeklyKinoDue(T("2026-11-20", 10)))?.id === kino.id);
await drafts.updateKinoSettings({ daily: false });
check("haftalik: kino o'chirilgan — kerak emas", (await drafts.weeklyKinoDue(T("2026-11-20", 10))) === null);
await drafts.updateKinoSettings({ daily: true });

// Kunlik maqola: haftalik kino kuni — o'sha kunning YAGONA maqolasi kino haqida (navbatdagi mavzu ertaga)
await drafts.updateSettings({ autoSeries: false, topics: ["Amir Temur"] });
const ready = []; drafts.alerts.draftReady = async (a) => { ready.push(a.title); return true; };
r = await drafts.runDailyIfDue(T("2026-11-20", 10));
check("kunlik (haftalik kino kuni): kino yozildi, mavzu navbatda qoldi", r === "done" && calls.length === before + 1 && calls.at(-1).categoryId === kino.id && calls.at(-1).topic === undefined && (await drafts.getSettings()).topics[0] === "Amir Temur", JSON.stringify(calls.at(-1)));
const weekly = (await db.query(`SELECT status, "scheduledAt" FROM articles ORDER BY id DESC LIMIT 1`)).rows[0];
check("haftalik kino — kunlik maqoladek avtomatik: bugun 10:30–23:00 oralig'ida, admin'ga xabar", weekly.status === "draft" && new Date(weekly.scheduledAt) >= T("2026-11-20", 10, 30) && new Date(weekly.scheduledAt) <= T("2026-11-20", 23) && ready.length === 0 && /Bugungi maqola tayyor/.test(alerts.at(-1)), JSON.stringify(weekly));
check("o'sha kuni ikkinchi maqola yo'q", (await drafts.runDailyIfDue(T("2026-11-20", 15))) === "skipped" && (await drafts.runKinoIfDue(T("2026-11-20", 15))) === "skipped" && calls.length === before + 1);
// Kino endi yangi (stub maqola hozir yaratildi) — ertasi kuni odatdagi mavzu
await db.query(`UPDATE articles SET "createdAt" = '2026-11-20T05:00:00Z' WHERE id = (SELECT MAX(id) FROM articles)`);
r = await drafts.runDailyIfDue(T("2026-11-21", 10));
check("ertasi kuni: odatdagi navbat (Amir Temur), kuniga bitta", r === "done" && calls.length === before + 2 && calls.at(-1).topic === "Amir Temur" && (await drafts.runKinoIfDue(T("2026-11-21", 11))) === "skipped", JSON.stringify(calls.at(-1)));

// Navbatda film bor kunda: kuniga bitta — kino (oddiy maqola ertaga)
await drafts.updateSettings({ topics: ["Ibn Sino"] });
await drafts.updateKinoSettings({ queue: ["Coco (2017 film)"] });
const b2 = calls.length;
const d1 = await drafts.runDailyIfDue(T("2026-11-22", 7)), k1 = await drafts.runKinoIfDue(T("2026-11-22", 7));
check("film navbatda: kuniga bitta — faqat kino", d1 === "skipped" && k1 === "done" && calls.length === b2 + 1 && calls[b2].topic === "Coco (2017 film)" && calls[b2].skipCheck === true && (await drafts.getSettings()).topics[0] === "Ibn Sino", JSON.stringify(calls.slice(b2)));

// Admin tugmasi: navbatni o'zgartirish va hozir yozish
st = await drafts.updateKinoSettings({ queue: ["  Inside Out 2 ", "", "Paddington 2"] });
check("navbatni tahrirlash: bo'sh qatorlar tashlanadi", JSON.stringify(st.queue) === JSON.stringify(["Inside Out 2", "Paddington 2"]));
const startedBefore = calls.length;
drafts.runKinoNow();
let threw = false; try { drafts.runKinoNow(); } catch { threw = true; }
check("hozir yozish: ikkinchi bosish rad etiladi", threw);
await new Promise((r) => setTimeout(r, 1500));
check("hozir yozish: o'sha kuni ham yozadi (force)", calls.length === startedBefore + 1 && calls.at(-1).topic === "Inside Out 2");

// 2026-11-16: yozilmay qolgan film — darhol chop etish (kutilmagan 18:00 emas)
const published = []; drafts.publishing.publishWithResults = async (id) => { published.push(id); await db.query(`UPDATE articles SET status='published' WHERE id=$1`, [id]); return { telegram: true, instagram: true }; };
const beforeNow = calls.length;
const rNow = await drafts.runKinoIfDue(T("2026-11-16", 9), true, true);
const nowArt = (await db.query(`SELECT * FROM articles ORDER BY id DESC LIMIT 1`)).rows[0];
check("darhol: navbatdagi film yozilib, kutmasdan chop etiladi", rNow === "done" && calls.length === beforeNow + 1 && calls.at(-1).topic === "Paddington 2" && published.includes(nowArt.id) && nowArt.status === "published" && !nowArt.scheduledAt, JSON.stringify({ rNow, topic: calls.at(-1)?.topic, published }));
check("darhol: navbatdan olib tashlanadi va admin'ga 'chop etildi' xabari", !(await drafts.getKinoSettings()).queue.includes("Paddington 2") && /chop etildi/.test(alerts.at(-1)));
check("bir martalik ish: ikkinchi marta ishlamaydi", await (async () => { const c = calls.length; await drafts.kinoRetryNowOnce(); await drafts.kinoRetryNowOnce(); return calls.length === c + 1; })());

// ---------- Sport: har kuni bittadan, 20:00 da ----------
check("sport: ertalab yozilsa — 20:00", DraftsService.sportPublishAt(T("2026-12-11", 9)).getTime() === T("2026-12-11", 20).getTime());
check("sport: 21:00 da yozilsa — 30 daqiqadan keyin", DraftsService.sportPublishAt(T("2026-12-11", 21)).getTime() === T("2026-12-11", 21, 30).getTime());
await drafts.sportKickoffOnce(); await drafts.sportKickoffOnce();
let sp = await drafts.getSportSettings();
check("sport kickoff: O'zbekiston terma jamoasi birinchi, takrorlanmaydi", sp.queue.length === SPORT_START_TOPICS.length && /Uzbekistan_national_football_team/.test(sp.queue[0]) && sp.daily === true, JSON.stringify(sp.queue.slice(0, 2)));
check("sport: bo'lim yo'q — o'tkazib yuboriladi", sp.hasCategory === false && (await drafts.runSportIfDue(T("2026-12-11", 9))) === "skipped");
const sportCat = await admin.createCategory({ name: "Sport", slug: "Sport" });
const before0 = calls.length; alerts.length = 0; fail = null;
check("sport: 19:30 da — kech, ertaga (yarim tunda chiqmasin)", (await drafts.runSportIfDue(T("2026-12-12", 19, 30))) === "skipped" && calls.length === before0);
check("sport: 05:00 da — hali erta", (await drafts.runSportIfDue(T("2026-12-12", 5))) === "skipped" && calls.length === before0);
let sr = await drafts.runSportIfDue(T("2026-12-12", 9));
const sArt = (await db.query(`SELECT "scheduledAt", "categoryId", status FROM articles ORDER BY id DESC LIMIT 1`)).rows[0];
check("sport 1-kun: navbatdagi mavzu, Sport bo'limi, skipCheck", sr === "done" && calls.at(-1).topic === SPORT_START_TOPICS[0] && calls.at(-1).categoryId === sportCat.id && calls.at(-1).skipCheck === true, JSON.stringify(calls.at(-1)));
check("sport 1-kun: 20:00 ga rejalashtirildi, qoralama holatida", new Date(sArt.scheduledAt).getTime() === T("2026-12-12", 20).getTime() && sArt.status === "draft", JSON.stringify(sArt));
check("sport 1-kun: admin'ga ⚽ xabar (20:00)", /Sport maqolasi tayyor/.test(alerts.at(-1)) && alerts.at(-1).includes("20:00"));
sp = await drafts.getSportSettings();
check("sport 1-kun: mavzu navbatdan chiqdi", sp.queue[0] === SPORT_START_TOPICS[1] && sp.lastRun === "2026-12-12");
check("sport: o'sha kuni ikkinchi marta yozilmaydi", (await drafts.runSportIfDue(T("2026-12-12", 15))) === "skipped" && calls.length === before0 + 1);
// Navbat bo'sh — AI Sport bo'limidan o'zi tanlaydi (har kuni chiqadi)
await drafts.updateSportSettings({ queue: [] });
sr = await drafts.runSportIfDue(T("2026-12-15", 9));
check("sport: navbat bo'sh — AI Sport bo'limidan mavzu tanlaydi", sr === "done" && !calls.at(-1).topic && calls.at(-1).categoryId === sportCat.id, JSON.stringify(calls.at(-1)));
// Xato — Wikipedia'da yo'q mavzu navbatdan chiqadi
await drafts.updateSportSettings({ queue: ["Yo'q mavzu", "Keyingi"] });
fail = new BadRequestException("Wikipedia'da topilmadi");
sr = await drafts.runSportIfDue(T("2026-12-17", 9));
sp = await drafts.getSportSettings();
check("sport: xato — navbatdan chiqadi, xato yoziladi, admin'ga xabar", sr === "failed" && sp.queue.length === 1 && sp.queue[0] === "Keyingi" && /Yo'q mavzu/.test(sp.lastError) && failed.some((f) => /Sport/.test(f[0])), JSON.stringify(sp));
fail = null;
await drafts.updateSportSettings({ daily: false });
check("sport: o'chirilgan — yozilmaydi", (await drafts.runSportIfDue(T("2026-12-19", 9))) === "skipped" && (await drafts.getSportSettings()).daily === false);
await drafts.updateSportSettings({ daily: true, queue: [] });

// ---------- Kuniga bitta: sport kunlari (sesh, pay, shan), qolganlari — kunlik, avtomatik ----------
check("hafta kuni (Toshkent): 2026-12-12 — shanba (6), 12-13 — yakshanba (7)", DraftsService.isoWeekday(T("2026-12-12", 9)) === 6 && DraftsService.isoWeekday(T("2026-12-13", 0, 30)) === 7);
check("bugungi tur: shanba — sport, yakshanba — kunlik", (await drafts.todaysSlot(T("2026-12-26", 9))) === "sport" && (await drafts.todaysSlot(T("2026-12-27", 9))) === "daily");
const rp = DraftsService.randomPublishAt(T("2026-12-27", 7), () => 0), rp2 = DraftsService.randomPublishAt(T("2026-12-27", 7), () => 0.9999);
check("tasodifiy vaqt: ertalab yozilsa — 09:00 dan 23:00 gacha", rp.getTime() === T("2026-12-27", 9).getTime() && rp2 <= T("2026-12-27", 23) && rp2 >= T("2026-12-27", 22, 59), `${rp.toISOString()} ${rp2.toISOString()}`);
check("tasodifiy vaqt: 15:00 da yozilsa — 15:30 dan oldin emas", DraftsService.randomPublishAt(T("2026-12-27", 15), () => 0).getTime() === T("2026-12-27", 15, 30).getTime());
await drafts.updateSettings({ topics: ["Al-Xorazmiy"] });
const b3 = calls.length;
check("sport kuni (shanba): kunlik maqola yozilmaydi — o'rniga sport", (await drafts.runDailyIfDue(T("2026-12-26", 9))) === "skipped" && (await drafts.runSportIfDue(T("2026-12-26", 9))) === "done" && calls.length === b3 + 1 && calls.at(-1).categoryId === sportCat.id);
check("sport bo'lmagan kun (yakshanba): sport yozilmaydi", (await drafts.runSportIfDue(T("2026-12-27", 9))) === "skipped");
const rd = await drafts.runDailyIfDue(T("2026-12-27", 9));
const dArt = (await db.query(`SELECT status, "scheduledAt" FROM articles ORDER BY id DESC LIMIT 1`)).rows[0];
check("yakshanba: kunlik maqola o'zi chiqadi — 09:30–23:00 oralig'ida tasodifiy", rd === "done" && dArt.status === "draft" && new Date(dArt.scheduledAt) >= T("2026-12-27", 9, 30) && new Date(dArt.scheduledAt) <= T("2026-12-27", 23) && /Bugungi maqola tayyor/.test(alerts.at(-1)), JSON.stringify(dArt));
check("kech (22:30) — kunlik maqola ertaga", (await drafts.runDailyIfDue(T("2026-12-29", 22, 30))) === "skipped" && (await drafts.getSettings()).lastRun === "2026-12-27");
// Maktab kuni (seshanba, payshanba): navbatda mavzu bo'lsa ham maktab mavzusi
await drafts.updateSportSettings({ days: [6] });
await drafts.updateSettings({ topics: ["Whale vocalization"] });
const sd = await drafts.runDailyIfDue(T("2026-12-29", 9));
check("maktab kuni (seshanba): maktab mavzusi, navbatdagi seriya qoladi", sd === "done" && calls.at(-1).source === "school" && !calls.at(-1).topic && (await drafts.getSettings()).topics[0] === "Whale vocalization", JSON.stringify(calls.at(-1)));
await db.query(`UPDATE articles SET "createdAt" = '2026-12-29T05:00:00Z' WHERE "categoryId" = $1`, [kino.id]);
const wd = await drafts.runDailyIfDue(T("2026-12-30", 9));
check("ertasi (chorshanba): navbatdagi mavzu davom etadi", wd === "done" && calls.at(-1).topic === "Whale vocalization", JSON.stringify(calls.at(-1)));
await drafts.updateSportSettings({ days: [1, 1, 9, 3] });
check("sport kunlari sozlanadi (noto'g'rilari tashlanadi)", JSON.stringify((await drafts.getSportSettings()).days) === "[1,3]");
await drafts.updateSettings({ autoPublish: false });
check("avtomatik chop etish o'chirilsa — sozlamada ko'rinadi", (await drafts.getSettings()).autoPublish === false);

await app.close();
await server.stop();
console.log(fails ? `\n${fails} ta tekshiruv yiqildi` : "\nHammasi o'tdi");
process.exit(fails ? 1 : 0);
