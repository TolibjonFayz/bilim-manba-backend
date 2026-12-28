// Maktab o'quvchilari uchun bo'lim: SchoolService (soxta AI) + PGlite
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createRequire } from "module";
import { fileURLToPath } from "url";

// Backend ildizi (test/pglite/ dan ikki pog'ona yuqori); testlar dist/ ni ishlatadi — avval `npm run build`
const BE = fileURLToPath(new URL("../../", import.meta.url));
process.chdir(BE);
const require = createRequire(BE + "package.json");
require("reflect-metadata");
const { Test } = require("@nestjs/testing");
const { SequelizeModule } = require("@nestjs/sequelize");
const { ConfigModule } = require("@nestjs/config");
const { AdminModule } = require(BE + "dist/admin/admin.module");
const { AdminService } = require(BE + "dist/admin/admin.service");
const { ArticlesModule } = require(BE + "dist/articles/articles.module");
const { ArticlesService } = require(BE + "dist/articles/articles.service");
const { DatabaseModule } = require(BE + "dist/database/database.module");
const { SchoolService, schoolDemand, schoolFromTitle } = require(BE + "dist/school/school.service");
const { DraftsService } = require(BE + "dist/drafts/drafts.service");
const { QuizService } = require(BE + "dist/quiz/quiz.service");

let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) fails++; };

const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 5501, host: "127.0.0.1" });
await server.start();
const mod = await Test.createTestingModule({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({})] }),
    SequelizeModule.forRoot({ dialect: "postgres", host: "127.0.0.1", port: 5501, username: "postgres", password: "postgres", database: "postgres", autoLoadModels: true, synchronize: true, logging: false, pool: { max: 1 } }),
    DatabaseModule, AdminModule, ArticlesModule,
  ],
}).compile();
const app = mod.createNestApplication({ logger: ["error"] });
await app.init();
const admin = app.get(AdminService), articles = app.get(ArticlesService), school = app.get(SchoolService), drafts = app.get(DraftsService);
clearTimeout(app.get(QuizService).timer); clearTimeout(drafts.timer);
await new Promise((r) => setTimeout(r, 500));

check("bitta SchoolService nusxasi (maqolalar va qoralamalar)", drafts.school === school && articles.school === school);

const bio = await admin.createCategory({ name: "Biologiya", slug: "Biologiya" });
await admin.createCategory({ name: "Tarix", slug: "Tarix" });
await admin.createCategory({ name: "Sport", slug: "Sport" });
await db.query(`INSERT INTO users ("fullName", email, password, role, "createdAt", "updatedAt") VALUES ('Admin','a@b.c','x','admin',now(),now())`);
const mk = (slug, status = "published") => admin.createArticle({ title: `Maqola ${slug}`, slug, categoryId: bio.id, type: "free", status, content: "https://r2.example/x.json", excerpt: `Tavsif ${slug}` });
const a1 = await mk("hujayra"), a2 = await mk("futbol"), a3 = await mk("qoralama", "draft");

// Soxta AI
const prompts = []; let reply = {};
school.llmOverride = { name: "fake", sourceBudget: 30000, json: async (sys, user) => { prompts.push({ sys, user }); return JSON.stringify(typeof reply === "function" ? reply(sys, user) : reply); } };

// 1) Mavjud maqolalarni belgilash
const pool = (await db.query(`SELECT id FROM articles WHERE status='published' ORDER BY "createdAt" DESC`)).rows.map((r) => r.id);
reply = { picks: [{ n: pool.indexOf(a1.id), subject: "Biologiya", grade: 6 }, { n: pool.indexOf(a1.id), subject: "Biologiya", grade: 6 }, { n: 99, subject: "x", grade: 5 }, { n: pool.indexOf(a2.id), subject: "", grade: 7 }] };
const marked = await school.classifyExisting();
check("belgilash: faqat yaroqli, takrorsiz (1 ta)", marked.length === 1 && marked[0].id === a1.id, JSON.stringify(marked));
check("belgilash: prompt sport va film sharhlarini chiqarib tashlashni so'raydi", /sport yangiliklari/.test(prompts.at(-1).sys) && !prompts.at(-1).user.includes("Maqola qoralama"));
const page = await articles.findBySlug("hujayra");
check("maqola sahifasi: school {Biologiya, 6}", page.school?.subject === "Biologiya" && page.school.grade === 6, JSON.stringify(page.school));
check("belgilanmagan maqola: school null", (await articles.findBySlug("futbol")).school === null);
await school.mark(a3.id, "Biologiya", 9);
const list = await school.listPublic();
check("/maktab ro'yxati: faqat chop etilganlar", list.length === 1 && list[0].slug === "hujayra" && list[0].grade === 6, JSON.stringify(list.map((x) => x.slug)));
// Maqola oxiridagi "shu sinf-fanning boshqa mavzulari"
const s1 = await mk("mitoz"), s2 = await mk("fotosintez"), s3 = await mk("evolyutsiya");
await school.mark(s1.id, "Biologiya", 6); await school.mark(s2.id, "Biologiya", 7); await school.mark(s3.id, "Biologiya", 6);
const sib = (await articles.findBySlug("hujayra")).school.siblings;
check("qo'shni mavzular: avval o'sha sinf, keyin yaqin sinf; o'zi va qoralama yo'q", sib.length === 3 && sib[0].grade === 6 && sib[1].grade === 6 && sib[2].slug === "fotosintez" && !sib.some((x) => x.slug === "hujayra" || x.slug === "qoralama"), JSON.stringify(sib));
for (const x of [s1, s2, s3]) await db.query(`DELETE FROM school_articles WHERE "articleId" = $1`, [x.id]);
for (const x of [s1, s2, s3]) await db.query(`UPDATE articles SET status = 'draft' WHERE id = $1`, [x.id]);

// 2) Navbatni to'ldirish
reply = { topics: [
  { title: "Fotosintez", topic: "Photosynthesis", subject: "biologiya", grade: 6 },
  { title: "Amir Temur davlati", topic: "Timurid Empire", subject: "Tarix", grade: 7 },
  { title: "Noma'lum fan", topic: "Something", subject: "Astrologiya", grade: 8 },
  { title: "Takror", topic: "photosynthesis", subject: "Biologiya", grade: 6 },
  { title: "Sinfsiz", topic: "Cell (biology)", subject: "Biologiya", grade: 15 },
] };
const q = await school.refill();
check("to'ldirish: noma'lum fan va takror tashlandi, fan bo'lim nomiga moslandi", q.length === 3 && q[0].subject === "Biologiya" && q.every((t) => t.subject !== "Astrologiya"), JSON.stringify(q));
check("to'ldirish: noto'g'ri sinf → null", q.find((t) => t.topic === "Cell (biology)").grade === null);
check("to'ldirish: prompt 5–11-sinf, bo'limlar va mavjud maqolalar bilan", /5–11-sinflar/.test(prompts.at(-1).sys) && prompts.at(-1).sys.includes("Biologiya") && prompts.at(-1).sys.includes("Informatika") && prompts.at(-1).sys.includes("Sport") && prompts.at(-1).sys.includes("Maqola hujayra"));

// 3) Navbatdan olish
const t1 = await school.nextTopic();
check("navbat: birinchisi olindi, qolgani 2 ta", t1.topic === "Photosynthesis" && (await school.queue()).length === 2);
await school.nextTopic(); await school.nextTopic();
reply = { topics: [{ title: "Fotosintez", topic: "Photosynthesis", subject: "Biologiya", grade: 6 }, { title: "Yangi", topic: "Mitosis", subject: "Biologiya", grade: 9 }] };
const t4 = await school.nextTopic();
check("navbat tugadi → AI qayta to'ldirdi, ishlatilgan mavzu takrorlanmadi", t4?.topic === "Mitosis", JSON.stringify(t4));
reply = { topics: [] };
check("AI hech narsa bermasa → null", (await school.nextTopic()) === null);

// 4b) Google qidiruv talabi: "N-sinf FAN" so'rovlari → navbat boshiga
const dem = schoolDemand([
  { query: "10 sinf informatika", impressions: 57 },
  { query: "10-sinf informatika", impressions: 35 },
  { query: "informatika 10 sinf", impressions: 39 },
  { query: "maktab uz 5 sinf matematika", impressions: 72 },
  { query: "8 sinf biologiya mavzulari", impressions: 90 },
  { query: "6 sinf õzbekiston tarixi", impressions: 4 },
  { query: "mariana botig'i", impressions: 57 },
  { query: "14 sinf fizika", impressions: 9 },
]);
check("talab: so'rovlar sinf-fanga yig'iladi (yozilish turlari birlashadi)", dem[0].subject === "Informatika" && dem[0].grade === 10 && dem[0].impressions === 131 && dem.some((d) => d.subject === "Matematika" && d.grade === 5) && dem.some((d) => d.subject === "Tarix" && d.grade === 6) && dem.length === 4, JSON.stringify(dem));
await school.mark(a1.id, "Kompyuter fanlari", 10);
check("eski bo'lim nomi 'Kompyuter fanlari' → Informatika", (await db.query(`SELECT subject FROM school_articles WHERE "articleId" = $1`, [a1.id])).rows[0].subject === "Informatika");
school.demandProvider = async () => [{ query: "10 sinf informatika", impressions: 300 }];
check("talab: 10-Informatika uchun maqola soni hisoblanadi", (await school.demandFocus())[0].have === 1);
await school.mark(a1.id, "Biologiya", 6);
school.demandProvider = async () => [{ query: "11 sinf informatika", impressions: 300 }, { query: "10 sinf biologiya mavzulari", impressions: 90 }, { query: "kam", impressions: 1 }];
const focus = await school.demandFocus();
check("talab: saytdagi maqolalar soni bilan (11-Informatika: hozir 0 ta)", focus[0].subject === "Informatika" && focus[0].grade === 11 && focus[0].have === 0 && focus.length === 2, JSON.stringify(focus));
await school.setJson("school_queue", [{ title: "Eski", topic: "Old topic", subject: "Tarix", grade: 7 }]);
reply = { topics: [{ title: "Algoritmlar", topic: "Algorithm", subject: "Informatika", grade: 11 }] };
const qd = await school.refill(5);
check("talab: prompt avvalo shu sinf-fanlarni so'raydi", /ENG AVVALO/.test(prompts.at(-1).sys) && prompts.at(-1).sys.includes("11-sinf Informatika (qidiruvda 300 marta") && prompts.at(-1).sys.includes("saytda 0 ta"));
check("talab: 'Informatika' bo'lim bo'lmasa ham maktab fani sifatida qabul qilinadi", qd.length === 1 && qd[0].subject === "Informatika");
const qq = await school.queue();
check("talab: yangilari boshida, eski navbat saqlanadi", qq[0].topic === "Algorithm" && qq[1].topic === "Old topic" && qq.length === 2, JSON.stringify(qq));

// 4b2) Darslik mavzulari ro'yxati
const { SYLLABUS, topicKey } = require(BE + "dist/school/syllabus");
const names = SYLLABUS.map((s) => s.chapters.flatMap((c) => c.topics.map((t) => topicKey(t.t))));
check("darslik: har ro'yxatda takror mavzu yo'q", names.every((l) => new Set(l).size === l.length));
check("darslik: ro'yxati yo'q sinf → null", (await school.syllabus("Tarix", 11)) === null && (await school.syllabus("", null)) === null);
const slugT = "buyuk-ipak-yoli-tarixi-va-ahamiyati-qadimgi-savdo-tarmoqlari";
const find = (s, t) => s.chapters.flatMap((c) => c.topics).find((x) => x.title === t);
check("darslik: maqolasi yo'q mavzu havolasiz", find(await school.syllabus("Tarix", 6), "Buyuk ipak yo'li").slug === null);
const ipak = await mk(slugT);
check("darslik: chop etilgan maqola havola bo'ladi", find(await school.syllabus("Tarix", 6), "Buyuk ipak yo'li").slug === slugT);
const kushon = await mk("kushonlar"), kd = await mk("xorazm-q", "draft");
await school.mark(kushon.id, "Tarix", 6, "Kushon  davlati");
await school.mark(kd.id, "Tarix", 6, "Qadimgi Xorazm");
await school.mark(kushon.id, "Tarix", 6);
const st = await school.syllabus("Tarix", 6);
check("darslik: AI yozgan maqola mavzusiga ulanadi, qoralama ulanmaydi", find(st, "Kushon davlati").slug === "kushonlar" && find(st, "Qadimgi Xorazm").slug === null);
school.demandProvider = async () => [{ query: "6 sinf tarix mavzulari", impressions: 300 }];
const { TOPIC_SOURCES, sourceKey } = require(BE + "dist/school/syllabus");
check("darslik: har manba ro'yxatdagi mavzuga tegishli", Object.entries(TOPIC_SOURCES).every(([k, l]) => { const [s, g] = k.split("|"); const ts = SYLLABUS.find((x) => x.subject === s && x.grade === +g).chapters.flatMap((c) => c.topics); return l.every(([t]) => ts.some((x) => x.t === t && !x.skip && !x.slug)); }));
await school.setJson("school_queue", [{ title: "Eski Bobil", topic: "Babylonia", subject: "Tarix", grade: 7 }, { title: "Boshqa", topic: "Old topic 2", subject: "Tarix", grade: 7 }]);
await school.setJson("school_used", ["athenian democracy"]);
school.demandProvider = async () => [{ query: "6 sinf tarix mavzulari", impressions: 300 }, { query: "9 sinf fizika", impressions: 50 }];
const n0 = prompts.length, bk = await school.refill(5), bq = await school.queue();
check("darslik: navbat AI'siz to'ladi, fanlar navbatma-navbat", prompts.length === n0 && bk.length === 5 && bk.map((t) => t.subject).join() === "Tarix,Fizika,Tarix,Fizika,Tarix", JSON.stringify(bk.map((t) => t.title)));
check("darslik: maqolasi bor va ishlatilgan mavzu olinmaydi", !bk.some((t) => t.title === "Kushon davlati" || t.title === "Afinada demokratiya"));
check("darslik: navbatdagi bir xil manba takrorlanmaydi", bq.filter((t) => sourceKey(t.topic) === "babylonia").length === 1 && bq.at(-1).title === "Boshqa" && bq.length === 6, JSON.stringify(bq.map((t) => t.title)));
const nb = await school.nextTopic();
check("darslik: navbatdagi mavzu to'liq havola bilan", nb.topic === "https://en.wikipedia.org/wiki/Babylonia");
await school.giveBack(nb);
check("maqola yozilmasa mavzu navbat boshiga qaytadi", (await school.queue())[0].title === "Bobil podsholigi" && !(await school.getJson("school_used", [])).some((u) => /babylonia/.test(u)) && (await school.queue()).length === 6);
const before = (await school.queue()).map((t) => t.title);
const after = (await school.queueAction("refill")).map((t) => t.title);
check("admin 'Yangi mavzular': tartib buzilmaydi, yangilari oxirida, takrorsiz", after.length === before.length + 20 && before.every((t, i) => after[i] === t) && new Set(after).size === after.length, `${before.length} → ${after.length}`);
for (const x of [ipak, kushon, kd]) { await db.query(`DELETE FROM school_articles WHERE "articleId" = $1`, [x.id]); await db.query(`UPDATE articles SET status = 'draft' WHERE id = $1`, [x.id]); }
school.demandProvider = undefined;

// 4c) Sarlavhasida "N-sinf FAN" bor, belgilanmagan maqolalar
check("sarlavhadan: '8-sinf biologiya mavzulari: ...' → Biologiya 8", JSON.stringify(schoolFromTitle("8-sinf biologiya mavzulari: odam organizmi")) === '{"subject":"Biologiya","grade":8}' && JSON.stringify(schoolFromTitle("Yer yuzi sirlari: 7-sinf geografiya mavzulari nimani o'rgatadi")) === '{"subject":"Geografiya","grade":7}' && schoolFromTitle("Qora tuynuklar") === null);
const tt = await admin.createArticle({ title: "10-sinf informatika mavzulari va raqamli ko'nikmalar", slug: "inf10", categoryId: bio.id, type: "free", status: "published", content: "https://r2.example/x.json", excerpt: "x" });
const marked2 = await school.markByTitles();
const tr = (await db.query(`SELECT subject, grade FROM school_articles WHERE "articleId" = $1`, [tt.id])).rows[0];
check("markByTitles: belgilanmagan maqola sarlavhasidan belgilandi", marked2 >= 1 && tr?.subject === "Informatika" && tr.grade === 10, JSON.stringify(tr));
await db.query(`DELETE FROM school_articles WHERE "articleId" = $1`, [tt.id]);
await db.query(`UPDATE articles SET status = 'draft' WHERE id = $1`, [tt.id]);

// 5) Admin: ro'yxat, olib tashlash, qaytarish, fan/sinf, qo'shish
const { AdminController } = require(BE + "dist/admin/admin.controller");
const ctrl = app.get(AdminController);
await school.setJson("school_queue", [{ title: "Eski", topic: "Old topic", subject: "Tarix", grade: 7 }, { title: "Kushon davlati", topic: "Kushan Empire", subject: "Tarix", grade: 6 }, { title: "Uch", topic: "Third", subject: "Fizika", grade: 7 }]);
let qv = await ctrl.schoolQueue();
check("admin navbat: darslikdan olingani belgilanadi", qv.length === 3 && !qv[0].fromBook && qv[1].fromBook === true);
qv = await ctrl.schoolQueueAction({ action: "first", topic: "Kushan Empire" });
check("admin navbat: birinchi qilish", qv.map((t) => t.title).join() === "Kushon davlati,Eski,Uch");
qv = await ctrl.schoolQueueAction({ action: "remove", topic: "Old topic" });
check("admin navbat: o'chirildi va AI qayta taklif qilmaydi", qv.map((t) => t.title).join() === "Kushon davlati,Uch" && (await school.getJson("school_used", [])).includes("old topic"));
const bad = async (b) => { try { await ctrl.schoolQueueAction(b); return 0; } catch (e) { return e.getStatus(); } };
check("admin navbat: noto'g'ri amal 400, yo'q mavzu 404", (await bad({ action: "x" })) === 400 && (await bad({ action: "first", topic: "yo'q" })) === 404 && (await bad(undefined)) === 400);
let al = await ctrl.schoolList();
check("admin ro'yxati: qoralama ham, hidden=false", al.length === 2 && al.every((r) => r.hidden === false) && al.some((r) => r.status === "draft"), JSON.stringify(al.map((r) => [r.slug, r.status, r.hidden])));
await ctrl.schoolSave(String(a1.id), { hidden: true });
check("olib tashlandi: /maktab'da yo'q", (await school.listPublic()).length === 0);
check("olib tashlandi: maqolada belgi yo'q", (await articles.findBySlug("hujayra")).school === null);
check("olib tashlandi: fan va sinf saqlandi", (await ctrl.schoolList()).find((r) => r.id === a1.id)?.subject === "Biologiya");
school.llmOverride = { name: "fake", sourceBudget: 30000, json: async (sys, user) => { prompts.push({ sys, user }); return JSON.stringify({ picks: [] }); } };
await school.classifyExisting();
check("AI qayta belgilashda yashirilgan maqola ro'yxatga kirmaydi", !prompts.at(-1).user.includes("Maqola hujayra") && prompts.at(-1).user.includes("Maqola futbol"));
await school.mark(a1.id, "Biologiya", 7);
check("AI mark() yashirishni bekor qilmaydi", (await school.listPublic()).length === 0);
await ctrl.schoolSave(String(a1.id), { hidden: false, subject: "  Kimyo ", grade: "8" });
const back = await school.listPublic();
check("qaytarildi + fan/sinf o'zgardi", back.length === 1 && back[0].subject === "Kimyo" && back[0].grade === 8, JSON.stringify(back));
await ctrl.schoolSave(String(a2.id), { subject: "Tarix", grade: 99 });
check("yangi maqola qo'shildi, noto'g'ri sinf → null", (await school.listPublic()).find((r) => r.slug === "futbol")?.grade === null);
let err = ""; try { await ctrl.schoolSave("99999", { subject: "Tarix" }); } catch (e) { err = e.constructor.name; }
check("yo'q maqola → NotFound", err === "NotFoundException", err);
err = ""; try { const a4 = await mk("yangi4"); await ctrl.schoolSave(String(a4.id), { grade: 5 }); } catch (e) { err = e.constructor.name; }
check("yangi maqola fansiz → BadRequest", err === "BadRequestException", err);

// 4) Kalit yo'q
school.llmOverride = undefined;
check("AI kaliti yo'q → refill [] va classify []", (await school.refill()).length === 0 && (await school.classifyExisting()).length === 0);

await app.close(); await server.stop(); await db.close();
console.log(fails ? `\n${fails} ta test YIQILDI` : "\nHAMMASI O'TDI");
process.exit(fails ? 1 : 0);
