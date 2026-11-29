import { Resvg } from '@resvg/resvg-js';
import { readFileSync } from 'fs';
import { join } from 'path';
import satori from 'satori';
import sharp from 'sharp';

/**
 * Qisqa video kadrlari (720×1280, 9:16): asos (muqova, brend, sarlavha) bir
 * marta chiziladi, har subtitr — shaffof qatlam sifatida ustiga qo'yiladi.
 * Shunday qilib serverda (Render bepul tarif, sekin CPU) tez ishlaydi.
 */
export const W = 720;
export const H = 1280;

const LOGO_URL =
  'https://res.cloudinary.com/dne7ddv2a/image/upload/f_png,c_scale,w_120/v1776068517/Logo_no_text_transparent_uytuse.png';

type Node = { type: string; props: Record<string, any> };
const h = (
  type: string,
  style: Record<string, any>,
  children?: any,
  extra: Record<string, any> = {},
): Node => ({ type, props: { style, children, ...extra } });

let fonts: { name: string; data: Buffer; weight: 500 | 700 }[] | undefined;
const loadFonts = () => {
  if (!fonts) {
    const dir = join(process.cwd(), 'assets', 'fonts');
    fonts = [
      {
        name: 'Space Grotesk',
        weight: 500,
        data: readFileSync(join(dir, 'space-grotesk-latin-500.woff')),
      },
      {
        name: 'Space Grotesk',
        weight: 700,
        data: readFileSync(join(dir, 'space-grotesk-latin-700.woff')),
      },
    ];
  }
  return fonts;
};

/** Shriftda yo'q belgilar (ʻ ʼ ‘ ’, emoji) tozalanadi */
export const cleanText = (s?: string | null) =>
  String(s ?? '')
    .replace(/[ʻʼ‘’`]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

async function toPng(tree: Node, transparent = false): Promise<Buffer> {
  const svg = await satori(tree as any, {
    width: W,
    height: H,
    fonts: loadFonts(),
  });
  return Buffer.from(
    new Resvg(svg, {
      fitTo: { mode: 'width', value: W },
      ...(transparent ? {} : { background: '#0b1020' }),
    })
      .render()
      .asPng(),
  );
}

async function dataUri(url: string, fetcher: typeof fetch) {
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? 'image/jpeg';
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

const coverUrl = (url: string) =>
  url.includes('res.cloudinary.com') && url.includes('/upload/')
    ? url.replace('/upload/', `/upload/f_jpg,q_auto,c_fill,g_auto,w_${W},h_${H}/`)
    : url;

const full = { position: 'absolute', top: 0, left: 0, width: W, height: H };

export type FrameSource = {
  title: string;
  category?: string | null;
  coverImage?: string | null;
};

/** Asos kadri: muqova + qorayish + brend + bo'lim + sarlavha + pastki yozuv */
export async function renderBase(
  src: FrameSource,
  fetcher: typeof fetch = fetch,
): Promise<Buffer> {
  const [cover, logo] = await Promise.all([
    src.coverImage ? dataUri(coverUrl(src.coverImage), fetcher) : null,
    dataUri(LOGO_URL, fetcher),
  ]);
  const title = cleanText(src.title);
  const category = cleanText(src.category);
  const tree = h(
    'div',
    {
      width: W,
      height: H,
      display: 'flex',
      position: 'relative',
      fontFamily: 'Space Grotesk',
      color: '#fff',
      background: 'linear-gradient(160deg, #5850ec, #1a1a2e)',
    },
    [
      cover
        ? h('img', { ...full, objectFit: 'cover' }, undefined, {
            src: cover,
            width: W,
            height: H,
          })
        : null,
      h('div', {
        ...full,
        display: 'flex',
        backgroundImage:
          'linear-gradient(180deg, rgba(5,8,20,0.7) 0%, rgba(5,8,20,0.2) 32%, rgba(5,8,20,0.45) 55%, rgba(5,8,20,0.92) 100%)',
      }),
      // Brend + bo'lim
      h(
        'div',
        {
          // Instagram Reels sarlavhasi (tepada ~120 px) ostida qolmasin
          position: 'absolute',
          top: 190,
          left: 40,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        },
        [
          h(
            'div',
            {
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 18px 8px 8px',
              borderRadius: 40,
              backgroundColor: 'rgba(0,0,0,0.5)',
              fontSize: 26,
              fontWeight: 700,
            },
            [
              logo
                ? h(
                    'img',
                    { width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', padding: 3 },
                    undefined,
                    { src: logo, width: 40, height: 40 },
                  )
                : null,
              h('div', { display: 'flex' }, 'Bilim Manba'),
            ].filter(Boolean),
          ),
          category
            ? h(
                'div',
                {
                  display: 'flex',
                  padding: '8px 18px',
                  borderRadius: 40,
                  backgroundColor: '#facc15',
                  color: '#111',
                  fontSize: 24,
                  fontWeight: 700,
                },
                category,
              )
            : null,
        ].filter(Boolean),
      ),
      // Sarlavha
      h(
        'div',
        {
          position: 'absolute',
          top: 275,
          left: 40,
          right: 110,
          display: 'flex',
          fontSize: title.length > 70 ? 36 : 42,
          fontWeight: 700,
          lineHeight: 1.25,
          textShadow: '0 2px 12px rgba(0,0,0,0.7)',
        },
        title,
      ),
      // Pastki yozuv
      h(
        'div',
        {
          // Pastdagi Instagram izohi (~250 px) ustida, chapda
          position: 'absolute',
          bottom: 290,
          left: 40,
          right: 110,
          display: 'flex',
          fontSize: 28,
          fontWeight: 500,
          color: 'rgba(255,255,255,0.9)',
        },
        "Davomi va test — bilimmanba.uz",
      ),
    ].filter(Boolean),
  );
  return toPng(tree);
}

/** Subtitr qatlami (shaffof), asos ustiga qo'yiladi */
export async function renderSubtitle(text: string): Promise<Buffer> {
  const t = cleanText(text);
  const tree = h(
    'div',
    {
      width: W,
      height: H,
      display: 'flex',
      position: 'relative',
      fontFamily: 'Space Grotesk',
    },
    h(
      'div',
      {
        // O'ngdagi Instagram tugmalari (♥ 💬 ↻) ostida qolmasin
        position: 'absolute',
        left: 40,
        right: 110,
        top: 640,
        display: 'flex',
        justifyContent: 'center',
      },
      h(
        'div',
        {
          display: 'flex',
          padding: '20px 28px',
          borderRadius: 24,
          backgroundColor: 'rgba(0,0,0,0.66)',
          color: '#fff',
          fontSize: t.length > 55 ? 40 : 46,
          fontWeight: 700,
          lineHeight: 1.28,
          textAlign: 'center',
        },
        t,
      ),
    ),
  );
  return toPng(tree, true);
}

/** Yakuniy kadr qatlami: sayt va kanal */
export async function renderOutro(): Promise<Buffer> {
  const line = (text: string, style: Record<string, any>) =>
    h('div', { display: 'flex', justifyContent: 'center', ...style }, text);
  const tree = h(
    'div',
    {
      width: W,
      height: H,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 26,
      fontFamily: 'Space Grotesk',
      color: '#fff',
      backgroundColor: 'rgba(5,8,20,0.8)',
    },
    [
      line("To'liq maqola, audio va test:", { fontSize: 40, fontWeight: 700 }),
      line('bilimmanba.uz', { fontSize: 70, fontWeight: 700, color: '#facc15' }),
      line('Telegram: @bilim_manba', { fontSize: 38, fontWeight: 500 }),
      line('Har kuni bitta qiziq maqola', {
        fontSize: 30,
        fontWeight: 500,
        color: 'rgba(255,255,255,0.8)',
      }),
    ],
  );
  return toPng(tree, true);
}

/** Asos + qatlam → JPEG kadr */
export function compose(base: Buffer, overlay?: Buffer): Promise<Buffer> {
  const img = sharp(base);
  return (overlay ? img.composite([{ input: overlay }]) : img)
    .jpeg({ quality: 86 })
    .toBuffer();
}
