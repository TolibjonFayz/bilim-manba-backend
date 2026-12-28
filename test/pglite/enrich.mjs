// Qidiruv uchun boyitish: 2-sahifadagi maqolaga yangi bo'limlar va savol-javob (PGlite)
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
const { AdminModule } = require(BE + "dist/admin/admin.module");
const { AdminService } = require(BE + "dist/admin/admin.service");
const { ArticlesModule } = require(BE + "dist/articles/articles.module");
const { DatabaseModule } = require(BE + "dist/database/database.module");
const { DraftsService, insertEnrichment, FAQ_HEADING } = require(BE + "dist/drafts/drafts.service");
const { QuizService } = require(BE + "dist/quiz/quiz.service");

let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) fails++; };

// ---------- 1) Sof funksiya ----------
const base = `<h2>Kirish</h2><p>Mariana botig'i — okeandagi eng chuqur joy.</p><h2>Shuningdek o'qing</h2><ul><li>x</li></ul><h2>Manbalar</h2><ul><li>Eski manba</li></ul>`;
const out = insertEnrichment(base, {
  sections: [{ title: "Chuqurligi <qancha>?", html: `<p>Taxminan 11 km.</p><script>alert(1)</script><a href="x">havola</a>` }],
  faq: [{ q: "Mariana botig'i qayerda?", a: "Tinch okeanining g'arbida." }],
  source: { url: "https://en.wikipedia.org/wiki/Mariana_Trench", title: "Mariana Trench" },
});
check("yangi bo'lim va savol-javob 'Shuningdek o'qing' dan oldin", out.indexOf("<h2>Chuqurligi &lt;qancha&gt;?</h2>") > out.indexOf("Kirish") && out.indexOf(FAQ_HEADING) < out.indexOf("Shuningdek o'qing") && out.indexOf("Chuqurligi") < out.indexOf(FAQ_HEADING), out);
check("AI HTML tozalanadi (script, havola yo'q)", !/script|alert|<a href="x"/.test(out.slice(0, out.indexOf("Shuningdek"))));
check("savol <h3>, javob <p>", out.includes("<h3>Mariana botig'i qayerda?</h3>\n<p>Tinch okeanining g'arbida.</p>"));
check("manba Manbalar ro'yxati boshiga qo'shildi", /<h2>Manbalar<\/h2><ul>\n<li><a href="https:\/\/en\.wikipedia\.org\/wiki\/Mariana_Trench"/.test(out) && out.includes("Eski manba"), out.slice(out.indexOf("<h2>Manbalar")));
const twice = insertEnrichment(out, { sections: [], faq: [{ q: "Yana?", a: "Ha." }], source: { url: "https://en.wikipedia.org/wiki/Mariana_Trench", title: "Mariana Trench" } });
check("ikkinchi marta: savol-javob va manba takrorlanmaydi", twice === out);
const noTail = insertEnrichment("<p>Faqat matn</p>", { sections: [{ title: "Yangi", html: "<p>a</p>" }], faq: [], source: { url: "https://w/x", title: "X" } });
check("Manbalar bo'lmasa — oxiriga bo'lim va Manbalar", noTail.startsWith("<p>Faqat matn</p>\n<h2>Yangi</h2>") && noTail.endsWith(`<h2>Manbalar</h2>\n<ul>\n<li><a href="https://w/x" target="_blank" rel="noopener">Wikipedia: X</a> (CC BY-SA 4.0)</li>\n</ul>`), noTail);

// ---------- 2) Servis ----------
const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 5571, host: "127.0.0.1" });
await server.start();
const mod = await Test.createTestingModule({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({})] }),
    SequelizeModule.forRoot({ dialect: "postgres", host: "127.0.0.1", port: 5571, username: "postgres", password: "postgres", database: "postgres", autoLoadModels: true, synchronize: true, logging: false, pool: { max: 1 } }),
    DatabaseModule, AdminModule, ArticlesModule,
  ],
}).compile();
const app = mod.createNestApplication({ logger: ["error"] });
await app.init();
const admin = app.get(AdminService), drafts = app.get(DraftsService);
clearTimeout(app.get(QuizService).timer); clearTimeout(drafts.timer);
await new Promise((r) => setTimeout(r, 500));

const cat = await admin.createCategory({ name: "Geografiya", slug: "Geografiya" });
const longText = `<h2>Kirish</h2>${"<p>Mariana botig'i Tinch okeanidagi eng chuqur joy hisoblanadi va olimlar uni ko'p yillardan beri o'rganadi.</p>".repeat(8)}<h2>Manbalar</h2><ul><li>Eski</li></ul>`;
const contents = { "https://r2.test/mariana.json": longText };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (contents[u]) return new Response(JSON.stringify({ message: contents[u] }));
  if (u.includes("wikipedia.org")) throw new Error("tarmoq yo'q (test)");
  return realFetch(url, init);
};
const uploads = [];
drafts.cloudflare.uploadJson = async (obj, name) => { const url = `https://r2.test/${name}`; uploads.push({ url, obj }); contents[url] = obj.message; return url; };
const art = await admin.createArticle({ title: "Mariana botig'i siri", slug: "mariana", categoryId: cat.id, type: "free", status: "published", content: "https://r2.test/mariana.json", excerpt: "Eski tavsif" });

const prompts = [];
drafts.llmOverride = {
  name: "fake",
  sourceBudget: 30000,
  json: async (sys, user) => {
    prompts.push({ sys, user });
    if (/Wikipedia maqolalarining aniq nomlarini/.test(sys)) return JSON.stringify({ titles: [] });
    return JSON.stringify({
      excerpt: "Mariana botig'i qanchalik chuqur va u yerda kimlar yashaydi? Okeanning eng chuqur nuqtasi haqida sodda va qiziqarli ma'lumotlar.",
      sections: [
        { title: "Botiq qanday paydo bo'lgan?", html: "<p>Ikki okean plitasi to'qnashadi.</p>" },
        { title: "U yerda kimlar yashaydi?", html: "<p>Maxsus moslashgan jonzotlar.</p>" },
      ],
      faq: [{ q: "Mariana botig'i qancha chuqur?", a: "Taxminan 11 kilometr." }, { q: "Mariana botig'i qayerda?", a: "Tinch okeanining g'arbiy qismida." }],
    });
  },
};
drafts.factCheck.check = async () => [];

const r = await drafts.enrichArticle("mariana", ["mariana botig'i", "mariana botig'i chuqurligi", "mariana botig'i"]);
const after = (await db.query(`SELECT content, excerpt, title FROM articles WHERE id = $1`, [art.id])).rows[0];
const newHtml = contents[after.content];
check("boyitish: yangi matn R2'ga, maqola yangi manzilga qaradi", r.articleId === art.id && uploads.length === 1 && after.content === uploads[0].url && after.content !== "https://r2.test/mariana.json");
check("boyitish: 2 bo'lim + savol-javob Manbalar'dan oldin, eski matn saqlandi", r.sections === 2 && r.faq === 2 && newHtml.includes("<h2>Botiq qanday paydo bo'lgan?</h2>") && newHtml.indexOf(FAQ_HEADING) < newHtml.indexOf("<h2>Manbalar") && newHtml.includes("eng chuqur joy hisoblanadi"), JSON.stringify(r));
check("boyitish: tavsif (excerpt) yangilandi, sarlavha o'zgarmadi", after.excerpt.startsWith("Mariana botig'i qanchalik chuqur") && after.title === "Mariana botig'i siri");
const writer = prompts.find((p) => /2-sahifada/.test(p.sys));
check("boyitish: AI'ga so'rovlar (takrorsiz), mavjud matn va qoidalar berildi", writer && writer.user.includes("QIDIRUV SO'ROVLARI: mariana botig'i; mariana botig'i chuqurligi") && writer.user.includes("MAVJUD MAQOLA") && /to'qima/.test(writer.sys) && /O'zbek tili qoidalari/.test(writer.sys));
const st = await drafts.enrichStatus("mariana");
check("holat: done, qo'shilganlar soni", st.state === "done" && st.sections === 2 && st.faq === 2 && st.queries.length === 2, JSON.stringify(st));

// Avval boyitilgan maqola qayta boyitilmaydi
let again = null; try { await drafts.enrichArticle("mariana", ["x"]); } catch (e) { again = e; }
check("ikkinchi boyitish rad etiladi, matn o'zgarmaydi", again?.status === 400 && /avval boyitilgan/.test(again.message) && uploads.length === 1);

// Xato: AI bo'sh javob → failed holati, maqola o'zgarmaydi
contents[after.content] = longText;
drafts.llmOverride.json = async () => JSON.stringify({ sections: [], faq: [] });
let err = null; try { await drafts.enrichArticle("mariana", ["x"]); } catch (e) { err = e; }
const after2 = (await db.query(`SELECT content FROM articles WHERE id = $1`, [art.id])).rows[0];
check("AI bo'sh javob → xato, maqola o'zgarmaydi, holat failed", err && after2.content === after.content && (await drafts.enrichStatus("mariana")).state === "failed");
let nf = null; try { await drafts.enrichArticle("yoq-maqola", []); } catch (e) { nf = e; }
check("noma'lum maqola → BadRequest", nf?.status === 400);

globalThis.fetch = realFetch;
await app.close(); await server.stop(); await db.close();
console.log(fails ? `\n${fails} ta test YIQILDI` : "\nHAMMASI O'TDI");
process.exit(fails ? 1 : 0);
