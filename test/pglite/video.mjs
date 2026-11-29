// Avtomatik qisqa video: subtitr vaqtlari, kadrlar, haqiqiy ffmpeg, Telegram + Instagram Reels (PGlite)
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { writeFileSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const BE = fileURLToPath(new URL("../../", import.meta.url));
process.chdir(BE);
process.env.VIDEO_LOOP = "off";
const require = createRequire(BE + "package.json");
require("reflect-metadata");
const { Test } = require("@nestjs/testing");
const { SequelizeModule } = require("@nestjs/sequelize");
const { ConfigModule } = require("@nestjs/config");
const sharp = require("sharp");
const ffmpeg = require("ffmpeg-static");
const { DatabaseModule } = require(BE + "dist/database/database.module");
const { AdminModule } = require(BE + "dist/admin/admin.module");
const { AdminService } = require(BE + "dist/admin/admin.service");
const { ArticlesModule } = require(BE + "dist/articles/articles.module");
const { DraftsService } = require(BE + "dist/drafts/drafts.service");
const { QuizService } = require(BE + "dist/quiz/quiz.service");
const { ChannelQuizService } = require(BE + "dist/publishing/channel-quiz.service");
const { DigestService } = require(BE + "dist/publishing/digest.service");
const { AudioService } = require(BE + "dist/audio/audio.service");
const { toMp3 } = require(BE + "dist/audio/audio-tools");
const { VideoService } = require(BE + "dist/video/video.service");
const { buildSegments, clipEnd, clipFrames, concatList } = require(BE + "dist/video/video-tools");
const { TelegramService } = require(BE + "dist/publishing/telegram.service");
const { InstagramService } = require(BE + "dist/publishing/instagram.service");

let fails = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) fails++; };

// ---------- 1) Sof funksiyalar ----------
const text = "Qora tuynuk. " + Array.from({ length: 30 }, (_, i) => `${i + 1}-gap juda qiziq, chunki u koinot haqida ko'p narsa aytadi va o'quvchini o'ylashga majbur qiladi.`).join(" ");
const segs = buildSegments(text, 120);
check("buildSegments: birinchi bo'lak — sarlavha, 0 s dan", segs[0].text === "Qora tuynuk." && segs[0].start === 0);
check("buildSegments: har bo'lak ≤ 70 belgi, vaqtlar ketma-ket", segs.every((s) => s.text.length <= 70) && segs.every((s, i) => i === 0 || Math.abs(s.start - segs[i - 1].end) < 1e-9), segs.map((s) => s.text.length).join());
check("buildSegments: oxirgi bo'lak audio oxirida tugaydi", Math.abs(segs.at(-1).end - 120) < 1e-6);
const clip = clipEnd(segs, 45, 120);
check("clipEnd: ~45 s, bo'lak chegarasida", clip > 40 && clip <= 46.5 && segs.some((s) => Math.abs(s.end - clip) < 1e-9), String(clip));
check("clipEnd: audio qisqa bo'lsa — audio uzunligi", clipEnd(buildSegments("Bir. Ikki.", 4), 45, 4) === 4);
const fr = clipFrames(segs, clip);
const sum = fr.reduce((a, f) => a + f.duration, 0);
check("clipFrames: davomiyliklar yig'indisi = klip", Math.abs(sum - clip) < 1e-6 && fr.every((f) => f.duration > 0), `${sum} vs ${clip}`);
const list = concatList([{ file: "f000.jpg", duration: 1.5 }, { file: "outro.jpg", duration: 3.5 }]);
check("concatList: fayl + duration, oxirgisi takrorlanadi", list === "file 'f000.jpg'\nduration 1.500\nfile 'outro.jpg'\nduration 3.500\nfile 'outro.jpg'\n", JSON.stringify(list));

// ---------- 2) Nest + PGlite ----------
const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 5561, host: "127.0.0.1" });
await server.start();
const mod = await Test.createTestingModule({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ CF_R2_PUBLIC_URL: "https://pub-test.r2.dev", TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHANNEL_ID: "@kanal" })] }),
    SequelizeModule.forRoot({ dialect: "postgres", host: "127.0.0.1", port: 5561, username: "postgres", password: "postgres", database: "postgres", autoLoadModels: true, synchronize: true, logging: false, pool: { max: 1 } }),
    DatabaseModule, ArticlesModule, AdminModule,
  ],
}).compile();
const app = mod.createNestApplication({ logger: ["error"] });
await app.init();
for (const S of [QuizService, DraftsService, ChannelQuizService, DigestService, AudioService]) clearTimeout(app.get(S).timer);
const video = app.get(VideoService); clearTimeout(video.timer);
await new Promise((r) => setTimeout(r, 300));
check("VideoService o'sha AudioService'dan foydalanadi", video.audio === app.get(AudioService));

// Soxta tashqi dunyo: R2 matn va audio, muqova rasmi, Telegram, Instagram, R2 yuklash
const RATE = 24000;
const sine = (sec) => { const n = Math.round(RATE * sec); const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(6000 * Math.sin((2 * Math.PI * 330 * i) / RATE)); return a; };
const mp3 = await toMp3(sine(60), RATE);
const cover = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#3366aa" } }).jpeg().toBuffer();
const texts = {};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith("https://r2.test/") && u.endsWith(".json")) return new Response(JSON.stringify({ message: texts[u] }));
  if (u.startsWith("https://r2.test/") && u.endsWith(".mp3")) return new Response(mp3, { headers: { "content-type": "audio/mpeg" } });
  return realFetch(url, init);
};
video.fetchOverride = async (url) => new Response(cover, { headers: { "content-type": "image/jpeg" } });
const uploads = [];
video.cloudflare.uploadVideo = async (buf, key) => { uploads.push({ key, buf }); return `https://pub-test.r2.dev/${key}`; };
const tgCalls = [];
const tgs = app.get(TelegramService);
tgs.call = async (method, body) => { tgCalls.push({ method, body }); return { ok: true }; };
const ig = app.get(InstagramService);
Object.defineProperty(ig, "configured", { get: () => true });
const reels = [];
let igFail = true;
ig.publishReel = async (url, caption) => { if (igFail) throw new Error("Instagram media: soxta xato"); reels.push({ url, caption }); return "123"; };

const admin = app.get(AdminService);
const cat = await admin.createCategory({ name: "Fan", slug: "Fan" });
const mk = async (slug, daysAgo, withAudio = true) => {
  const url = `https://r2.test/${slug}.json`;
  texts[url] = `<h2>Kirish</h2>${Array.from({ length: 8 }, (_, i) => `<p>${i + 1}-xatboshi. ${"Bu maqola matnining qiziq bir qismi, o'qing. ".repeat(6)}</p>`).join("")}`;
  const a = await admin.createArticle({ title: `Qora tuynuk ${slug}`, slug, categoryId: cat.id, type: "free", status: "published", content: url, excerpt: "Qisqa tavsif", coverImage: "https://img.test/c.jpg", tags: "koinot, fizika" });
  await db.query(`UPDATE articles SET "createdAt" = now() - ($1 || ' days')::interval WHERE id = $2`, [String(daysAgo), a.id]);
  if (withAudio) await db.query(`INSERT INTO article_audio ("articleId", url, seconds, voice) VALUES ($1, $2, 60, 'Charon')`, [a.id, `https://r2.test/${slug}.mp3`]);
  return a;
};
const OLD = await mk("eski", 10);
const NOAUDIO = await mk("audiosiz", 0, false);
const A = await mk("yangi", 1);

check("navbat: faqat yangi + audiosi bor maqola", (await video.nextArticleId()) === A.id);

const t0 = Date.now();
const r1 = await video.tick();
const sec = ((Date.now() - t0) / 1000).toFixed(1);
check("tick: video yasaldi, Telegram ketdi, Instagram xato → 'failed'", r1 === "failed" && uploads.length === 1, `${r1}, ${sec} s`);
const up = uploads[0];
check("R2 kaliti videos/<id>-<slug>-…mp4", up && up.key.startsWith(`videos/${A.id}-yangi-`) && up.key.endsWith(".mp4"), up?.key);

// Haqiqiy MP4ni ffmpeg bilan o'qiymiz
const dir = mkdtempSync(join(tmpdir(), "bmv-"));
writeFileSync(join(dir, "v.mp4"), up.buf);
const probe = spawnSync(ffmpeg, ["-hide_banner", "-i", join(dir, "v.mp4")], { encoding: "utf8" }).stderr;
rmSync(dir, { recursive: true, force: true });
const dur = (() => { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; })();
check("MP4: H.264 720x1280 + AAC", /Video: h264/.test(probe) && /720x1280/.test(probe) && /Audio: aac/.test(probe), probe.split("\n").filter((l) => /Stream|Duration/.test(l)).join(" | "));
check("MP4: ~45 s klip + 3.5 s yakuniy kadr", dur > 42 && dur < 52, `${dur} s`);
check("MP4: hajmi ≤ 20 MB (Telegram URL limiti)", up.buf.length < 20e6 && up.buf.length > 50e3, `${(up.buf.length / 1e6).toFixed(2)} MB`);

const vids = tgCalls.filter((c) => c.method === "sendVideo");
check("Telegram: sendVideo — kanal, URL, 720x1280, davomiylik, 2 tugma", vids.length === 1 && vids[0].body.chat_id === "@kanal" && vids[0].body.video === `https://pub-test.r2.dev/${up.key}` && vids[0].body.width === 720 && vids[0].body.height === 1280 && vids[0].body.duration > 40 && vids[0].body.supports_streaming && vids[0].body.reply_markup.inline_keyboard.length === 2 && /utm_medium%3Dvideo_site|utm_medium=video_site/.test(JSON.stringify(vids[0].body.reply_markup)), JSON.stringify(vids[0]?.body).slice(0, 300));
let row = (await db.query(`SELECT * FROM article_video WHERE "articleId" = $1`, [A.id])).rows[0];
check("jadval: url, tgPostedAt bor; igPostedAt yo'q; xato yozildi, fails=1", row.url && row.tgPostedAt && !row.igPostedAt && /Instagram/.test(row.error) && row.fails === 1, JSON.stringify({ ...row, url: !!row.url }));

// Qayta urinish: Instagram tuzaldi — video qayta yasalmaydi, Telegram takrorlanmaydi
igFail = false;
check("navbat: xatoli maqola qayta tanlanadi", (await video.nextArticleId()) === A.id);
const r2 = await video.tick();
row = (await db.query(`SELECT * FROM article_video WHERE "articleId" = $1`, [A.id])).rows[0];
check("qayta: Instagram Reels joylandi, xato tozalandi", r2 === "done" && row.igPostedAt && row.error === null && reels.length === 1 && reels[0].url === row.url, r2);
check("qayta: video qayta yasalmadi, Telegram takrorlanmadi", uploads.length === 1 && tgCalls.filter((c) => c.method === "sendVideo").length === 1);
check("Reels izohi: sarlavha + hashtaglar", reels[0].caption.startsWith("Qora tuynuk yangi") && /#bilimmanba/.test(reels[0].caption) && /#koinot/.test(reels[0].caption), reels[0].caption.slice(0, 120));
check("hammasi tayyor → idle", (await video.tick()) === "idle" && (await video.nextArticleId()) === null);
check("eski va audiosiz maqolalarga video yo'q", (await db.query(`SELECT count(*)::int n FROM article_video WHERE "articleId" IN ($1, $2)`, [OLD.id, NOAUDIO.id])).rows[0].n === 0);

// 3 marta xato → navbatdan chiqadi
const B = await mk("buzuq", 0);
video.cloudflare.uploadVideo = async () => { throw new Error("R2 ishlamadi"); };
for (let i = 0; i < 3; i++) await video.tick();
row = (await db.query(`SELECT * FROM article_video WHERE "articleId" = $1`, [B.id])).rows[0];
check("3 ta xatodan keyin navbatdan chiqadi", row.fails === 3 && /R2/.test(row.error) && (await video.nextArticleId()) === null, JSON.stringify(row));

// Sozlamalar
let st = await video.settings({ enabled: false });
check("o'chirish: status.enabled=false, tick 'skipped'", st.enabled === false && (await video.tick()) === "skipped");
st = await video.settings({ enabled: true, instagram: false });
check("status: Telegram/Instagram holati, oxirgi videolar", st.enabled && st.telegram && st.instagram === false && st.telegramConfigured && st.recent.length === 2 && st.recent.some((v) => v.articleId === A.id && v.title === "Qora tuynuk yangi"), JSON.stringify({ ...st, recent: st.recent.length }));

globalThis.fetch = realFetch;
await app.close(); await server.stop(); await db.close();
console.log(fails ? `\n${fails} ta test YIQILDI` : "\nHAMMASI O'TDI");
process.exit(fails ? 1 : 0);
