import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { spawn } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { AudioService } from '../audio/audio.service';
import { CloudflareService } from '../cloudflare/cloudflare.service';
import { InstagramService } from '../publishing/instagram.service';
import { TelegramService } from '../publishing/telegram.service';
import { compose, renderBase, renderOutro, renderSubtitle, W, H } from './video-frames';
import { buildSegments, clipEnd, clipFrames, concatList } from './video-tools';

const MIN_MS = 60 * 1000;
const BOOT_DELAY_MS = 6 * MIN_MS;
const TICK_MS = 15 * MIN_MS;
const FRESH_DAYS = 3;
const MAX_FAILS = 3;
const TARGET_SEC = 45;
const OUTRO_SEC = 3.5;
const FFMPEG_TIMEOUT_MS = 20 * MIN_MS;

const K = {
  enabled: 'video_auto', // 'off' — o'chirilgan; yo'q — yoqilgan
  telegram: 'video_tg',
  instagram: 'video_ig',
};

export type VideoRow = {
  articleId: number;
  title: string;
  slug: string;
  url: string | null;
  seconds: number | null;
  bytes: number | null;
  tgPostedAt: string | null;
  igPostedAt: string | null;
  fails: number;
  error: string | null;
  createdAt: string;
};

/** ffmpeg bajariladigan fayli (ffmpeg-static; Render'da ham ishlaydi) */
function ffmpegPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('ffmpeg-static') as string | null;
  if (!p) throw new Error('ffmpeg topilmadi (ffmpeg-static)');
  return p;
}

function runFfmpeg(args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath(), args, { cwd });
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

/**
 * Avtomatik qisqa video (Reels): yangi maqolaning audiosi tayyor bo'lgach
 * serverda 9:16 video yasaladi (muqova, sarlavha, subtitrlar, audio boshi
 * ~45 s, "bilimmanba.uz" yakuniy kadri), R2'ga yuklanadi va Telegram kanal
 * hamda Instagram Reels'ga joylanadi. Har maqola uchun bir marta.
 */
@Injectable()
export class VideoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VideoService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastTick: { at: string; result: string; reason: string; articleId?: number } | null = null;
  /** Testlar uchun: soxta fetch (muqova va logo) */
  fetchOverride?: typeof fetch;

  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly audio: AudioService,
    private readonly cloudflare: CloudflareService,
    private readonly telegram: TelegramService,
    private readonly instagram: InstagramService,
  ) {}

  onModuleInit() {
    // 2026-11-29: Render bepul tarifida (512 MB) server ichida video yasash
    // xotirani to'ldirib, jarayonni o'ldirdi — fon ishi faqat VIDEO_LOOP=on bo'lsa
    if (process.env.VIDEO_LOOP !== 'on') return;
    this.timer = setTimeout(() => void this.loop(), BOOT_DELAY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  private async loop() {
    try {
      await this.tick();
    } catch (err: any) {
      this.logger.warn(`Video: ${err?.message}`);
    }
    this.timer = setTimeout(() => void this.loop(), TICK_MS);
    this.timer.unref();
  }

  private note(result: string, reason: string, articleId?: number) {
    this.lastTick = { at: new Date().toISOString(), result, reason, articleId };
    return result;
  }

  // ---------- sozlamalar ----------

  private async get(key: string) {
    const rows = await this.sequelize.query<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = :key',
      { replacements: { key }, type: QueryTypes.SELECT },
    );
    return rows[0]?.value ?? null;
  }

  private async set(key: string, value: string) {
    await this.sequelize.query(
      `INSERT INTO app_settings (key, value, "updatedAt") VALUES (:key, :value, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()`,
      { replacements: { key, value } },
    );
  }

  private async on(key: string) {
    return (await this.get(key)) !== 'off';
  }

  // ---------- navbat ----------

  /** Yangi (≤3 kun), audiosi bor, videosi hali yo'q (yoki xato, <3 urinish) */
  async nextArticleId(now = new Date()): Promise<number | null> {
    const rows = await this.sequelize.query<{ id: number }>(
      `SELECT a.id FROM articles a
         JOIN article_audio au ON au."articleId" = a.id
         LEFT JOIN article_video v ON v."articleId" = a.id
        WHERE a.status = 'published'
          AND COALESCE(a."scheduledAt", a."createdAt") > :since
          AND (v."articleId" IS NULL OR (v.error IS NOT NULL AND v.fails < :max))
        ORDER BY COALESCE(a."scheduledAt", a."createdAt") DESC
        LIMIT 1`,
      {
        replacements: {
          since: new Date(now.getTime() - FRESH_DAYS * 24 * 60 * MIN_MS),
          max: MAX_FAILS,
        },
        type: QueryTypes.SELECT,
      },
    );
    return rows[0]?.id ?? null;
  }

  async tick(now = new Date()): Promise<string> {
    if (this.running) return this.note('skipped', 'oldingisi hali ishlayapti');
    if (!(await this.on(K.enabled))) return this.note('skipped', "o'chirilgan");
    const id = await this.nextArticleId(now);
    if (!id) return this.note('idle', "yangi maqolalar uchun video tayyor");
    return this.process(id);
  }

  /** Admin: bitta maqola uchun hozir (qayta) yasash va joylash — fonda */
  runNow(articleId?: number) {
    if (this.running) return { started: false, reason: 'Hozir video yasalyapti' };
    void (async () => {
      if (articleId) {
        await this.sequelize.query('DELETE FROM article_video WHERE "articleId" = :id', {
          replacements: { id: articleId },
        });
        await this.process(articleId);
      } else await this.tick();
    })().catch((err) => this.logger.warn(`Video (qo'lda): ${err?.message}`));
    return { started: true };
  }

  /** Yasash → yuklash → Telegram → Instagram. Xatolar yoziladi, keyingi tekshiruvda qayta */
  async process(articleId: number): Promise<string> {
    this.running = true;
    const errors: string[] = [];
    try {
      const [row] = await this.sequelize.query<{ url: string | null; tgPostedAt: any; igPostedAt: any }>(
        'SELECT url, "tgPostedAt", "igPostedAt" FROM article_video WHERE "articleId" = :id',
        { replacements: { id: articleId }, type: QueryTypes.SELECT },
      );
      let url = row?.url ?? null;
      const src = await this.audio.videoSource(articleId);

      if (!url) {
        const t0 = Date.now();
        const { mp4, seconds } = await this.render(articleId, src);
        url = await this.cloudflare.uploadVideo(
          mp4,
          `videos/${articleId}-${src.slug}-${Date.now().toString(36)}.mp4`.slice(0, 200),
        );
        await this.sequelize.query(
          `INSERT INTO article_video ("articleId", url, seconds, bytes)
           VALUES (:id, :url, :seconds, :bytes)
           ON CONFLICT ("articleId") DO UPDATE SET url = EXCLUDED.url, seconds = EXCLUDED.seconds, bytes = EXCLUDED.bytes, error = NULL`,
          { replacements: { id: articleId, url, seconds: Math.round(seconds), bytes: mp4.length } },
        );
        this.logger.log(
          `Video tayyor: ${src.title} (${Math.round(seconds)} s, ${(mp4.length / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - t0) / 1000)} s)`,
        );
      }
      const seconds = await this.videoSeconds(articleId);

      if (!row?.tgPostedAt && this.telegram.configured && (await this.on(K.telegram))) {
        try {
          await this.telegram.sendArticleVideo({ title: src.title, slug: src.slug, url, seconds });
          await this.mark(articleId, 'tgPostedAt');
        } catch (err: any) {
          errors.push(`Telegram: ${err?.message}`);
        }
      }
      if (!row?.igPostedAt && this.instagram.configured && (await this.on(K.instagram))) {
        try {
          const meta = await this.meta(articleId);
          await this.instagram.publishReel(url, this.instagram.buildCaption(meta));
          await this.mark(articleId, 'igPostedAt');
        } catch (err: any) {
          errors.push(`Instagram: ${err?.message}`);
        }
      }
    } catch (err: any) {
      errors.push(String(err?.message ?? err));
    } finally {
      this.running = false;
    }

    if (errors.length) {
      const msg = errors.join(' · ').slice(0, 500);
      await this.sequelize.query(
        `INSERT INTO article_video ("articleId", error, fails) VALUES (:id, :msg, 1)
         ON CONFLICT ("articleId") DO UPDATE SET error = :msg, fails = article_video.fails + 1`,
        { replacements: { id: articleId, msg } },
      );
      this.logger.warn(`Video (${articleId}): ${msg}`);
      return this.note('failed', msg.slice(0, 160), articleId);
    }
    await this.sequelize.query('UPDATE article_video SET error = NULL WHERE "articleId" = :id', {
      replacements: { id: articleId },
    });
    return this.note('done', 'video tayyor va joylandi', articleId);
  }

  private async mark(id: number, col: 'tgPostedAt' | 'igPostedAt') {
    await this.sequelize.query(`UPDATE article_video SET "${col}" = now() WHERE "articleId" = :id`, {
      replacements: { id },
    });
  }

  private async videoSeconds(id: number) {
    const [r] = await this.sequelize.query<{ seconds: number }>(
      'SELECT seconds FROM article_video WHERE "articleId" = :id',
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    return Number(r?.seconds ?? 0);
  }

  private async meta(id: number) {
    const [a] = await this.sequelize.query<{ title: string; excerpt: string; tags: string; category: string | null }>(
      `SELECT a.title, a.excerpt, a.tags, c.name AS category FROM articles a
         LEFT JOIN categories c ON c.id = a."categoryId" WHERE a.id = :id`,
      { replacements: { id }, type: QueryTypes.SELECT },
    );
    return { title: a.title, excerpt: a.excerpt, tags: a.tags, category: { name: a.category ?? undefined } };
  }

  /** Kadrlar (satori + sharp) + ffmpeg → MP4 (720×1280, H.264 + AAC) */
  async render(
    articleId: number,
    src: { title: string; category: string | null; coverImage: string | null; seconds: number; text: string },
    target = TARGET_SEC,
  ): Promise<{ mp4: Buffer; seconds: number }> {
    const segments = buildSegments(src.text, src.seconds);
    const clip = clipEnd(segments, target, src.seconds);
    const frames = clipFrames(segments, clip);
    if (!frames.length) throw new Error("Subtitr uchun matn yo'q");

    const dir = await mkdtemp(join(tmpdir(), `bm-video-${articleId}-`));
    try {
      const fetcher = this.fetchOverride ?? fetch;
      const base = await renderBase(src, fetcher);
      const list: { file: string; duration: number }[] = [];
      for (let i = 0; i < frames.length; i++) {
        const file = `f${String(i).padStart(3, '0')}.jpg`;
        await writeFile(join(dir, file), await compose(base, await renderSubtitle(frames[i].text)));
        list.push({ file, duration: frames[i].duration });
      }
      await writeFile(join(dir, 'outro.jpg'), await compose(base, await renderOutro()));
      list.push({ file: 'outro.jpg', duration: OUTRO_SEC });
      await writeFile(join(dir, 'list.txt'), concatList(list));
      await writeFile(join(dir, 'audio.mp3'), await this.audio.audioBytes(articleId));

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
          '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '24',
          '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
          '-movflags', '+faststart', '-threads', '1',
          'out.mp4',
        ],
        dir,
      );
      return { mp4: await readFile(join(dir, 'out.mp4')), seconds: total };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  // ---------- admin ----------

  async settings(body: { enabled?: boolean; telegram?: boolean; instagram?: boolean }) {
    if (typeof body.enabled === 'boolean') await this.set(K.enabled, body.enabled ? 'on' : 'off');
    if (typeof body.telegram === 'boolean') await this.set(K.telegram, body.telegram ? 'on' : 'off');
    if (typeof body.instagram === 'boolean') await this.set(K.instagram, body.instagram ? 'on' : 'off');
    return this.status();
  }

  async status() {
    const recent = await this.sequelize.query<VideoRow>(
      `SELECT v."articleId", a.title, a.slug, v.url, v.seconds, v.bytes, v."tgPostedAt", v."igPostedAt",
              v.fails, v.error, v."createdAt"
         FROM article_video v JOIN articles a ON a.id = v."articleId"
        ORDER BY v."createdAt" DESC LIMIT 6`,
      { type: QueryTypes.SELECT },
    );
    return {
      enabled: await this.on(K.enabled),
      telegram: await this.on(K.telegram),
      instagram: await this.on(K.instagram),
      telegramConfigured: this.telegram.configured,
      instagramConfigured: this.instagram.configured,
      running: this.running,
      lastTick: this.lastTick,
      pending: (await this.nextArticleId()) !== null,
      recent,
    };
  }
}
