import { spawn } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { compose, H, renderBase, renderOutro, renderSubtitle, W } from './video-frames';
import { buildSegments, clipEnd, clipFrames, concatList } from './video-tools';

/**
 * Qisqa video yasash (kadrlar + ffmpeg). DIQQAT: bu Render serverida
 * ISHLATILMAYDI (512 MB xotiraga sig'maydi, 2026-11-29 jarayonni o'ldirdi) —
 * GitHub Actions ishchisi (scripts/video-worker.mjs) chaqiradi.
 */
export const OUTRO_SEC = 3.5;
export const TARGET_SEC = 45;
const FFMPEG_TIMEOUT_MS = 15 * 60 * 1000;

export type VideoSource = {
  title: string;
  category: string | null;
  coverImage: string | null;
  seconds: number;
  text: string;
};

function ffmpegPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('ffmpeg-static') as string | null;
  if (!p) throw new Error('ffmpeg topilmadi (ffmpeg-static)');
  return p;
}

function runFfmpeg(args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (d) => {
      err = (err + String(d)).slice(-2000);
    });
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('ffmpeg juda uzoq ishladi'));
    }, FFMPEG_TIMEOUT_MS);
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg (${code}): ${err.split('\n').slice(-4).join(' ').slice(0, 300)}`));
    });
  });
}

/** Kadrlar (satori + sharp) + ffmpeg → MP4 (720×1280, H.264 + AAC) */
export async function renderVideo(opts: {
  src: VideoSource;
  audio: Buffer;
  fetcher?: typeof fetch;
  target?: number;
}): Promise<{ mp4: Buffer; seconds: number }> {
  const { src } = opts;
  const segments = buildSegments(src.text, src.seconds);
  const clip = clipEnd(segments, opts.target ?? TARGET_SEC, src.seconds);
  const frames = clipFrames(segments, clip);
  if (!frames.length) throw new Error("Subtitr uchun matn yo'q");

  const dir = await mkdtemp(join(tmpdir(), 'bm-video-'));
  try {
    const base = await renderBase(src, opts.fetcher ?? fetch);
    const list: { file: string; duration: number }[] = [];
    for (let i = 0; i < frames.length; i++) {
      const file = `f${String(i).padStart(3, '0')}.jpg`;
      await writeFile(join(dir, file), await compose(base, await renderSubtitle(frames[i].text)));
      list.push({ file, duration: frames[i].duration });
    }
    await writeFile(join(dir, 'outro.jpg'), await compose(base, await renderOutro()));
    list.push({ file: 'outro.jpg', duration: OUTRO_SEC });
    await writeFile(join(dir, 'list.txt'), concatList(list));
    await writeFile(join(dir, 'audio.mp3'), opts.audio);

    const total = clip + OUTRO_SEC;
    const fade = Math.max(0, clip - 0.6).toFixed(2);
    await runFfmpeg(
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'concat', '-safe', '0', '-i', 'list.txt',
        '-i', 'audio.mp3',
        '-filter_complex',
        `[0:v]fps=25,format=yuv420p,scale=${W}:${H}[v];[1:a]atrim=0:${clip.toFixed(2)},afade=t=out:st=${fade}:d=0.6,apad[a]`,
        '-map', '[v]', '-map', '[a]',
        '-t', total.toFixed(2),
        '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '23',
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
        '-movflags', '+faststart',
        'out.mp4',
      ],
      dir,
    );
    return { mp4: await readFile(join(dir, 'out.mp4')), seconds: total };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
