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

// ---------- 2) Video yasash (ishchi qismi, haqiqiy ffmpeg) ----------
const { renderVideo } = require(BE + "dist/video/video-render");
const { raw } = require("express");
const RATE = 24000;
const sine = (sec) => { const n = Math.round(RATE * sec); const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(6000 * Math.sin((2 * Math.PI * 330 * i) / RATE)); return a; };
const mp3 = await toMp3(sine(60), RATE);
const cover = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#3366aa" } }).jpeg().toBuffer();
const imgFetch = async () => new Response(cover, { headers: { "content-type": "image/jpeg" } });
const t0 = Date.now();
const { mp4, seconds: vsec } = await renderVideo({ src: { title: "Qora tuynuk", category: "Fan", coverImage: "https://img.test/c.jpg", seconds: 60, text }, audio: mp3, fetcher: imgFetch });
const dir = mkdtempSync(join(tmpdir(), "bmv-"));
writeFileSync(join(dir, "v.mp4"), mp4);
const probe = spawnSync(ffmpeg, ["-hide_banner", "-i", join(dir, "v.mp4")], { encoding: "utf8" }).stderr;
rmSync(dir, { recursive: true, force: true });
const dur = (() => { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; })();
check("renderVideo: H.264 720x1280 + AAC", /Video: h264/.test(probe) && /720x1280/.test(probe) && /Audio: aac/.test(probe), probe.split("\n").filter((l) => /Stream|Duration/.test(l)).join(" | "));
check("renderVideo: ~45 s klip + 3.5 s yakuniy kadr", dur > 42 && dur < 52 && Math.abs(dur - vsec) < 1, `${dur} s, ${((Date.now() - t0) / 1000).toFixed(1)} s ichida`);
check("renderVideo: hajmi ≤ 20 MB (Telegram URL limiti)", mp4.length < 20e6 && mp4.length > 50e3, `${(mp4.length / 1e6).toFixed(2)} MB`);

// ---------- 3) Backend: navbat, qabul qilish, joylash (PGlite + HTTP) ----------
const TOKEN = "worker-secret-1234567890";
const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 5561, host: "127.0.0.1" });
await server.start();
const mod = await Test.createTestingModule({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ CF_R2_PUBLIC_URL: "https://pub-test.r2.dev", TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHANNEL_ID: "@kanal", VIDEO_WORKER_TOKEN: TOKEN })] }),
    SequelizeModule.forRoot({ dialect: "postgres", host: "127.0.0.1", port: 5561, username: "postgres", password: "postgres", database: "postgres", autoLoadModels: true, synchronize: true, logging: false, pool: { max: 1 } }),
    DatabaseModule, ArticlesModule, AdminModule,
  ],
}).compile();
const app = mod.createNestApplication({ logger: ["error"] });
app.setGlobalPrefix("api");
app.use("/api/video-worker", raw({ type: "video/mp4", limit: "40mb" }));
await app.listen(3561, "127.0.0.1");
const API = "http://127.0.0.1:3561/api";
for (const S of [QuizService, DraftsService, ChannelQuizService, DigestService, AudioService]) clearTimeout(app.get(S).timer);
const video = app.get(VideoService); clearTimeout(video.timer);
await new Promise((r) => setTimeout(r, 300));
check("VideoService o'sha AudioService'dan foydalanadi", video.audio === app.get(AudioService));

const texts = {};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.startsWith("https://r2.test/") && u.endsWith(".json")) return new Response(JSON.stringify({ message: texts[u] }));
  return realFetch(url, init);
};
const uploads = [];
video.cloudflare.uploadVideo = async (buf, key) => { uploads.push({ key, size: buf.length }); return `https://pub-test.r2.dev/${key}`; };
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

const get = (path, token = TOKEN) => realFetch(`${API}${path}`, { headers: { "x-worker-token": token } });
check("ishchi: kalitsiz → 400", (await get("/video-worker/next", "")).status === 400);
check("ishchi: noto'g'ri kalit → 400", (await get("/video-worker/next", "worker-secret-0000000000")).status === 400);
const nx = await (await get("/video-worker/next")).json();
check("ishchi: navbatda yangi + audiosi bor maqola, matn va audio manzili bilan", nx.job?.articleId === A.id && nx.job.audioUrl === "https://r2.test/yangi.mp3" && nx.job.text.startsWith("Qora tuynuk yangi.") && nx.job.seconds === 60 && nx.job.coverImage === "https://img.test/c.jpg", JSON.stringify(nx).slice(0, 200));
let st = await video.status();
check("status: ishchi ulangan vaqti yozildi", st.workerConfigured && st.workerSeenAt && Date.now() - Date.parse(st.workerSeenAt) < 60000);

const post = (path, body, type = "video/mp4") => realFetch(`${API}${path}`, { method: "POST", headers: { "x-worker-token": TOKEN, "Content-Type": type }, body });
check("qabul: MP4 bo'lmagan fayl → 400", (await post(`/video-worker/${A.id}?seconds=48`, Buffer.alloc(20000, 1))).status === 400);
const upRes = await post(`/video-worker/${A.id}?seconds=${vsec.toFixed(1)}`, mp4);
const upJson = await upRes.json();
check("qabul: haqiqiy MP4 (HTTP, xom tana) → R2 manzili", upRes.status === 200 && upJson.url?.startsWith(`https://pub-test.r2.dev/videos/${A.id}-yangi-`) && uploads[0]?.size === mp4.length, JSON.stringify(upJson));
const rowOf = async (id) => (await db.query(`SELECT * FROM article_video WHERE "articleId" = $1`, [id])).rows[0];
let row;
for (let i = 0; i < 50; i++) { row = await rowOf(A.id); if (row?.error) break; await new Promise((x) => setTimeout(x, 100)); }
const vids = tgCalls.filter((c) => c.method === "sendVideo");
check("Telegram: sendVideo — kanal, URL, 720x1280, davomiylik, 2 tugma", vids.length === 1 && vids[0].body.chat_id === "@kanal" && vids[0].body.video === upJson.url && vids[0].body.width === 720 && vids[0].body.height === 1280 && vids[0].body.duration > 40 && vids[0].body.supports_streaming && vids[0].body.reply_markup.inline_keyboard.length === 2 && /video_site/.test(JSON.stringify(vids[0].body.reply_markup)), JSON.stringify(vids[0]?.body).slice(0, 300));
check("jadval: url, tgPostedAt bor; Instagram xatosi yozildi, fails=1", row.url && row.tgPostedAt && !row.igPostedAt && /Instagram/.test(row.error) && row.fails === 1, JSON.stringify({ ...row, url: !!row.url }));
check("navbat: videosi bor maqola ishchiga qayta berilmaydi", (await video.nextArticleId()) === null);

igFail = false;
const r2 = await video.tick();
row = await rowOf(A.id);
check("qayta joylash (tick): Instagram Reels chiqdi, xato tozalandi", r2 === "done" && row.igPostedAt && row.error === null && reels.length === 1 && reels[0].url === row.url, r2);
check("qayta joylash: Telegram takrorlanmadi, qayta yuklanmadi", tgCalls.filter((c) => c.method === "sendVideo").length === 1 && uploads.length === 1);
check("Reels izohi: sarlavha + hashtaglar", reels[0].caption.startsWith("Qora tuynuk yangi") && /#bilimmanba/.test(reels[0].caption) && /#koinot/.test(reels[0].caption), reels[0].caption.slice(0, 120));
check("hammasi joylangan → idle", (await video.tick()) === "idle");
check("eski va audiosiz maqolalarga video yo'q", (await db.query(`SELECT count(*)::int n FROM article_video WHERE "articleId" IN ($1, $2)`, [OLD.id, NOAUDIO.id])).rows[0].n === 0);

// Ishchi 3 marta yasay olmadi → navbatdan chiqadi
const B = await mk("buzuq", 0);
for (let i = 0; i < 3; i++) {
  const j = await (await get("/video-worker/next")).json();
  await post(`/video-worker/${j.job.articleId}/fail`, JSON.stringify({ error: "ffmpeg xato" }), "application/json");
}
row = await rowOf(B.id);
check("ishchi xatosi 3 marta → navbatdan chiqadi", row.fails === 3 && /ffmpeg/.test(row.error) && (await (await get("/video-worker/next")).json()).job === null, JSON.stringify(row));

// GitHub ishchisini server o'zi chaqiradi (cron kechikadi)
check("dispatch: GITHUB_DISPATCH_TOKEN yo'q → skipped", (await video.maybeDispatch()) === "skipped");
Object.defineProperty(video, "dispatchToken", { get: () => "github_pat_test" });
const gh = [];
let ghStatus = 204;
video.fetchOverride = async (url, init) => { gh.push({ url: String(url), init }); return new Response(ghStatus === 204 ? null : JSON.stringify({ message: "Resource not accessible by personal access token" }), { status: ghStatus }); };
check("dispatch: navbat bo'sh → chaqirilmaydi", (await video.maybeDispatch()) === "skipped" && gh.length === 0);
const D = await mk("dispatch", 0);
const now0 = new Date();
check("dispatch: navbatda maqola → GitHub workflow_dispatch (video.yml, master, token)", (await video.maybeDispatch(now0)) === "sent" && gh.length === 1 && gh[0].url === "https://api.github.com/repos/TolibjonFayz/bilim-manba-backend/actions/workflows/video.yml/dispatches" && JSON.parse(gh[0].init.body).ref === "master" && gh[0].init.headers.Authorization === "Bearer github_pat_test", gh[0]?.url);
check("dispatch: 20 daqiqa ichida qayta chaqirilmaydi", (await video.maybeDispatch(new Date(now0.getTime() + 10 * 60000))) === "skipped" && gh.length === 1);
ghStatus = 403;
check("dispatch: GitHub rad etsa → failed, xato statusda", (await video.maybeDispatch(new Date(now0.getTime() + 21 * 60000))) === "failed" && /403/.test((await video.status()).dispatchError ?? ""), (await video.status()).dispatchError);
ghStatus = 204;
check("dispatch: tick ham chaqiradi", (await video.tick(), true) && gh.length >= 2);
await db.query(`DELETE FROM article_audio WHERE "articleId" = $1`, [D.id]);

// O'chirilgan bo'lsa ishchiga ish berilmaydi
await mk("yana", 0);
st = await video.settings({ enabled: false });
check("o'chirilgan: ishchiga ish yo'q, tick 'skipped'", st.enabled === false && (await (await get("/video-worker/next")).json()).job === null && (await video.tick()) === "skipped");
st = await video.settings({ enabled: true, instagram: false });
check("status: sozlamalar va oxirgi videolar", st.enabled && st.telegram && st.instagram === false && st.pending && st.recent.some((v) => v.articleId === A.id && v.title === "Qora tuynuk yangi"), JSON.stringify({ ...st, recent: st.recent.length }));

globalThis.fetch = realFetch;
await app.close(); await server.stop(); await db.close();
console.log(fails ? `\n${fails} ta test YIQILDI` : "\nHAMMASI O'TDI");
process.exit(fails ? 1 : 0);
