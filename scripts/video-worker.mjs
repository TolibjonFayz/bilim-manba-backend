// GitHub Actions video ishchisi: backend'dan navbatdagi maqolani oladi,
// qisqa video (720x1280) yasaydi va MP4ni backend'ga yuboradi — backend uni
// R2'ga yuklab, Telegram kanal va Instagram Reels'ga joylaydi.
// Ishlatish: npm run build && VIDEO_WORKER_TOKEN=... node scripts/video-worker.mjs
import { createRequire } from "module";
import { fileURLToPath } from "url";

const BE = fileURLToPath(new URL("../", import.meta.url));
process.chdir(BE); // shriftlar: assets/fonts
const require = createRequire(BE + "package.json");
const { renderVideo } = require(BE + "dist/video/video-render");

const API = (process.env.BACKEND_URL || "https://bilim-manba-backend.onrender.com/api").replace(/\/$/, "");
const TOKEN = process.env.VIDEO_WORKER_TOKEN || "";
const MAX_JOBS = Number(process.env.MAX_JOBS || 3);
if (!TOKEN) {
  console.log("VIDEO_WORKER_TOKEN yo'q — GitHub Settings → Secrets'ga qo'shing");
  process.exit(1);
}
const headers = { "x-worker-token": TOKEN };

// Render bepul tarifi uxlab qolgan bo'lishi mumkin — uyg'onguncha qayta urinish
async function call(path, init = {}, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(`${API}${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(120_000) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${res.status}: ${json.message ?? "xato"}`);
      return json;
    } catch (err) {
      if (i >= tries || /^4\d\d:/.test(err.message)) throw err;
      console.log(`  qayta urinish (${i}): ${err.message}`);
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
}

for (let n = 0; n < MAX_JOBS; n++) {
  const { job } = await call("/video-worker/next");
  if (!job) {
    console.log(n ? "Navbat tugadi" : "Navbat bo'sh — yangi video kerak emas");
    break;
  }
  console.log(`▶ #${job.articleId} ${job.title} (audio ${job.seconds} s)`);
  try {
    const t0 = Date.now();
    const res = await fetch(job.audioUrl, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`audio olinmadi (${res.status})`);
    const audio = Buffer.from(await res.arrayBuffer());
    const { mp4, seconds } = await renderVideo({ src: job, audio });
    console.log(`  yasaldi: ${seconds.toFixed(1)} s, ${(mp4.length / 1e6).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    const up = await call(`/video-worker/${job.articleId}?seconds=${seconds.toFixed(1)}`, {
      method: "POST",
      headers: { "Content-Type": "video/mp4" },
      body: mp4,
    });
    console.log(`  yuborildi: ${up.url}`);
  } catch (err) {
    console.log(`  ⚠️ xato: ${err.message}`);
    await call(`/video-worker/${job.articleId}/fail`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: String(err.message).slice(0, 400) }),
    }).catch(() => {});
  }
}
