/**
 * Qisqa video uchun sof funksiyalar (tarmoqsiz — testlanadi). Frontend'dagi
 * app/utils/shortVideo.ts bilan bir xil hisob: audio maqola matnini bir tekis
 * tezlikda o'qiydi, shuning uchun bo'lak boshlanishi = belgi o'rni / tezlik.
 */

export type Segment = { text: string; start: number; end: number };

/** Matn → subtitr bo'laklari (≤ max belgi), vaqtlari bilan */
export function buildSegments(
  text: string,
  totalSeconds: number,
  max = 70,
): Segment[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || !totalSeconds) return [];
  const cps = clean.length / totalSeconds;
  const pieces: { text: string; at: number }[] = [];
  const re = /[^.!?]+[.!?]*\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    let offset = m.index;
    let rest = m[0];
    while (rest.trim().length > max) {
      let cut = rest.lastIndexOf(', ', max);
      if (cut < max * 0.4) cut = rest.lastIndexOf(' ', max);
      if (cut <= 0) cut = max;
      else cut += 1;
      pieces.push({ text: rest.slice(0, cut).trim(), at: offset });
      offset += cut;
      rest = rest.slice(cut);
    }
    if (rest.trim()) pieces.push({ text: rest.trim(), at: offset });
  }
  return pieces.map((p, i) => ({
    text: p.text,
    start: p.at / cps,
    end: (pieces[i + 1]?.at ?? clean.length) / cps,
  }));
}

/** Klip uzunligi: maqsadga eng yaqin bo'lak oxiri (gap o'rtasida uzilmasin) */
export function clipEnd(segments: Segment[], target: number, audioSec: number) {
  const limit = Math.min(target, audioSec);
  let best = 0;
  for (const s of segments) {
    if (s.end <= limit + 1.5) best = s.end;
    else break;
  }
  return Math.min(best || limit, audioSec);
}

/**
 * ffmpeg concat ro'yxati: har subtitr kadri o'z davomiyligi bilan, oxirida
 * yakuniy kadr. Oxirgi fayl concat demuxer talabiga ko'ra ikki marta yoziladi.
 */
/** Fayl nomi (kadrlar papkasidagi oddiy nom): qo'shtirnoq va teskari chiziq olib tashlanadi */
const safe = (f: string) => f.split(String.fromCharCode(92)).join('/').split("'").join('');

export function concatList(
  frames: { file: string; duration: number }[],
): string {
  const lines: string[] = [];
  for (const f of frames) {
    lines.push(`file '${safe(f.file)}'`);
    lines.push(`duration ${Math.max(0.04, f.duration).toFixed(3)}`);
  }
  const last = frames[frames.length - 1];
  if (last)
    lines.push(`file '${safe(last.file)}'`);
  return lines.join('\n') + '\n';
}

/** Klip ichidagi subtitr kadrlari: [0, clip] oralig'ida, bo'shliqsiz */
export function clipFrames(segments: Segment[], clip: number) {
  const inClip = segments.filter((s) => s.start < clip - 0.05);
  return inClip.map((s, i) => {
    const start = i === 0 ? 0 : s.start;
    const end = i === inClip.length - 1 ? clip : Math.min(inClip[i + 1].start, clip);
    return { text: s.text, duration: end - start };
  });
}
