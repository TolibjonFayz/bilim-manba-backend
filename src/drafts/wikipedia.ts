/**
 * Wikipedia'dan manba matnini olish. Matn CC BY-SA 4.0 litsenziyasida —
 * undan tayyorlangan maqolada manba havolasi va litsenziya ko'rsatiladi.
 */

// Wikimedia API'lari User-Agent talab qiladi
const UA = 'BilimManba/1.0 (https://bilimmanba.uz)';
const MAX_EXTRACT = 7000;

/**
 * Mavzu haqiqatan yo'q (tarmoq xatosidan farqli) — kunlik rejimda bunday
 * mavzu navbatdan chiqariladi, tarmoq xatosida esa navbatda qoladi.
 */
export class WikiNotFoundError extends Error {}

export interface WikiSource {
  lang: string;
  title: string;
  url: string;
  text: string;
}

// Wikipedia band bo'lsa — qisqa kutib qayta so'raymiz
const BUSY_DELAYS_MS = [1500, 4000, 8000];

async function getJson(url: string): Promise<any> {
  for (let i = 0; ; i++) {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    let problem: string;
    let busy: boolean;
    if (res.ok) {
      const j: any = await res.json();
      // API xatosi HTTP 200 bilan keladi ("cirrussearch-too-busy-error").
      // Bu "mavzu topilmadi" EMAS — aks holda yaxshi mavzu navbatdan o'chadi
      if (!j?.error) return j;
      problem = `Wikipedia: ${j.error.code ?? 'xato'}`;
      busy = /busy|ratelimit|maxlag|timeout|unavailable/i.test(
        String(j.error.code),
      );
    } else {
      problem = `Wikipedia HTTP ${res.status}`;
      busy = res.status === 429 || res.status >= 500;
    }
    if (!busy || i >= BUSY_DELAYS_MS.length) throw new Error(problem);
    await new Promise((r) => setTimeout(r, BUSY_DELAYS_MS[i]));
  }
}

const api = (lang: string, params: Record<string, string>) =>
  `https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({
    format: 'json',
    formatversion: '2',
    origin: '*',
    ...params,
  })}`;

/** "https://en.wikipedia.org/wiki/Black_hole" → { lang: 'en', title: 'Black hole' } */
export function parseWikiUrl(input: string) {
  const m = input
    .trim()
    .match(/^https?:\/\/([a-z-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i);
  if (!m) return null;
  return {
    lang: m[1].toLowerCase(),
    title: decodeURIComponent(m[2]).replace(/_/g, ' '),
  };
}

async function search(lang: string, query: string): Promise<string | null> {
  const j = await getJson(
    api(lang, {
      action: 'query',
      list: 'search',
      srsearch: query,
      srlimit: '1',
      srnamespace: '0',
    }),
  );
  return j?.query?.search?.[0]?.title ?? null;
}

/** uz maqolaning inglizcha nusxasi (to'liqroq bo'ladi) */
async function englishTitle(lang: string, title: string) {
  const j = await getJson(
    api(lang, {
      action: 'query',
      prop: 'langlinks',
      lllang: 'en',
      titles: title,
      redirects: '1',
    }),
  );
  return (j?.query?.pages?.[0]?.langlinks?.[0]?.title as string) ?? null;
}

export async function fetchArticle(
  lang: string,
  title: string,
  maxChars = MAX_EXTRACT,
): Promise<WikiSource> {
  const j = await getJson(
    api(lang, {
      action: 'query',
      prop: 'extracts|info',
      explaintext: '1',
      exsectionformat: 'plain',
      inprop: 'url',
      redirects: '1',
      titles: title,
    }),
  );
  const page = j?.query?.pages?.[0];
  const text = String(page?.extract ?? '').trim();
  if (!page || page.missing || text.length < 300) {
    throw new WikiNotFoundError(
      `Wikipedia'da "${title}" bo'yicha yetarli matn topilmadi`,
    );
  }
  // "Manbalar", "Havolalar" kabi oxirgi bo'limlar kerak emas
  const cut = text.search(
    /\n(See also|References|Notes|External links|Further reading|Manbalar|Havolalar|Adabiyotlar)\n/,
  );
  return {
    lang,
    title: page.title,
    url: page.fullurl,
    text: (cut > 0 ? text.slice(0, cut) : text).slice(0, maxChars),
  };
}

/**
 * Mavzu (o'zbekcha yoki inglizcha so'z) yoki Wikipedia havolasidan manba topadi.
 * Avval inglizcha Wikipedia (eng to'liq), topilmasa — o'zbekcha.
 */
export async function findSource(
  topic: string,
  maxChars = MAX_EXTRACT,
): Promise<WikiSource> {
  const link = parseWikiUrl(topic);
  if (link) return fetchArticle(link.lang, link.title, maxChars);

  const en = await search('en', topic);
  if (en) return fetchArticle('en', en, maxChars);

  const uz = await search('uz', topic);
  if (uz) {
    const enTitle = await englishTitle('uz', uz).catch(() => null);
    return enTitle
      ? fetchArticle('en', enTitle, maxChars)
      : fetchArticle('uz', uz, maxChars);
  }
  throw new WikiNotFoundError(`"${topic}" mavzusi Wikipedia'dan topilmadi`);
}

/** Inglizcha Wikipedia'ning bugungi tanlangan maqolasi (Today's featured article) */
export async function featuredToday(
  date = new Date(),
  maxChars = MAX_EXTRACT,
): Promise<WikiSource> {
  const [y, m, d] = date.toISOString().slice(0, 10).split('-');
  const j = await getJson(
    `https://en.wikipedia.org/api/rest_v1/feed/featured/${y}/${m}/${d}`,
  );
  const title = j?.tfa?.titles?.normalized ?? j?.tfa?.title;
  if (!title) throw new WikiNotFoundError('Bugungi tanlangan maqola topilmadi');
  return fetchArticle('en', title, maxChars);
}

/**
 * Asosiy maqolaga mazmunan yaqin 1–2 ta boshqa Wikipedia maqolasi
 * ("morelike:" qidiruvi: "Black hole" → "Supermassive black hole",
 * "Timur" → "Timurid Empire"). Ro'yxat/xronologiya sahifalari olinmaydi.
 */
export async function related(
  main: WikiSource,
  count: number,
  maxChars: number,
): Promise<WikiSource[]> {
  if (count <= 0) return [];
  const j = await getJson(
    api(main.lang, {
      action: 'query',
      list: 'search',
      srsearch: `morelike:${main.title}`,
      srlimit: '8',
      srnamespace: '0',
    }),
  );
  const titles: string[] = (j?.query?.search ?? [])
    .map((r: any) => String(r.title))
    .filter(
      (t: string) =>
        t !== main.title &&
        !/\(disambiguation\)|^(List|Outline|Timeline|Index|Glossary) of/i.test(
          t,
        ),
    )
    .slice(0, count);
  const out = await Promise.all(
    titles.map((t) => fetchArticle(main.lang, t, maxChars).catch(() => null)),
  );
  return out.filter((x): x is WikiSource => Boolean(x));
}
