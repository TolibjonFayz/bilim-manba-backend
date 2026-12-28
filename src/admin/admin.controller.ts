import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  UseInterceptors,
  UploadedFile,
  Query,
  StreamableFile,
  Header,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminService } from './admin.service';
import { DraftsService } from '../drafts/drafts.service';
import { Period, StatsService } from '../stats/stats.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { SearchConsoleService } from '../search-console/search-console.service';
import { AdminAlertService } from '../publishing/admin-alert.service';
import { ChannelQuizService } from '../publishing/channel-quiz.service';
import { SeriesService } from '../series/series.service';
import { SchoolService } from '../school/school.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { PublishingService } from '../publishing/publishing.service';
import { DigestService } from '../publishing/digest.service';
import { WeeklyChampionService } from '../publishing/weekly-champion.service';
import { AudioService } from '../audio/audio.service';
import { VideoService } from '../video/video.service';
import { InjectModel } from '@nestjs/sequelize';
import { Article } from '../articles/models/article.model';
import { Category } from '../categories/models/category.model';
import { MailerService } from '../mailer/mailer.service';
import { memoryStorage } from 'multer';

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin')
export class AdminController {
  private readonly audioLogger = new Logger('AdminAudio');
  constructor(
    private adminService: AdminService,
    private drafts: DraftsService,
    private stats: StatsService,
    private searchConsole: SearchConsoleService,
    private alerts: AdminAlertService,
    private series: SeriesService,
    private school: SchoolService,
    private channelQuiz: ChannelQuizService,
    private analytics: AnalyticsService,
    private publishing: PublishingService,
    private digest: DigestService,
    private champion: WeeklyChampionService,
    private audio: AudioService,
    private video: VideoService,
    @InjectModel(Article) private articleModel: typeof Article,
    private mailer: MailerService,
  ) {}

  // Dashboard statistika
  @Get('stats')
  getStats() {
    return this.adminService.getStats();
  }

  // Barcha userlar — faollik ko'rsatkichlari bilan
  @Get('users')
  getUsers() {
    return this.stats.users();
  }

  // Statistika hisoboti: day | week | month | year
  @Get('stats/report')
  statsReport(@Query('period') period: string) {
    return this.stats.report((period || 'week') as Period);
  }

  // Saytning o'z statistikasi: tashriflar, o'qish vaqti, bosishlar, email formalari
  @Get('analytics')
  analyticsReport(@Query('period') period: string) {
    return this.analytics.report((period || 'week') as Period);
  }

  // Hozir saytda kimlar bor (so'nggi 5 daqiqa)
  @Get('analytics/live')
  analyticsLive() {
    return this.analytics.live();
  }

  // Bitta tashrif — qadamma-qadam
  @Get('analytics/session/:id')
  analyticsSession(@Param('id') id: string) {
    return this.analytics.session(id);
  }

  // Google Search Console: umumiy ko'rinish (7 | 28 | 90 kun)
  @Get('search-console')
  searchConsoleOverview(@Query('days') days: string) {
    return this.searchConsole.overview(Number(days) || 28);
  }

  // Google Search Console: so'nggi maqolalar indekslanganmi
  @Get('search-console/indexing')
  searchConsoleIndexing(@Query('refresh') refresh: string) {
    return this.searchConsole.indexing(20, refresh === '1');
  }

  // Barcha maqolalar
  @Get('articles')
  getArticles() {
    return this.adminService.getArticles();
  }

  // Maqola qo'shish
  @Post('articles')
  createArticle(@Body() dto: any) {
    return this.adminService.createArticle(dto);
  }

  // Maqola yangilash
  @Put('articles/:id')
  updateArticle(@Param('id') id: string, @Body() dto: any) {
    return this.adminService.updateArticle(+id, dto);
  }

  // Maqolani Telegram kanalga (qayta) yuborish
  @Post('articles/:id/telegram')
  postToTelegram(@Param('id') id: string) {
    return this.adminService.postToTelegram(+id);
  }

  // Maqolani Instagram'ga (qayta) yuborish: post + story
  @Post('articles/:id/instagram')
  postToInstagram(@Param('id') id: string) {
    return this.adminService.postToInstagram(+id);
  }

  // Instagram kartochkasini oldindan ko'rish: ?format=feed | story
  @Get('articles/:id/social-preview')
  @Header('Content-Type', 'image/jpeg')
  @Header('Cache-Control', 'no-store')
  async socialPreview(
    @Param('id') id: string,
    @Query('format') format?: string,
  ) {
    const jpeg = await this.adminService.socialPreview(
      +id,
      format === 'story' ? 'story' : 'feed',
    );
    return new StreamableFile(jpeg);
  }

  // Avtomatik nashr holati: Telegram sozlanganmi, keyingi rejalashtirilgan vaqt
  @Get('publishing/status')
  publishingStatus() {
    return this.adminService.publishingStatus();
  }

  // AI qoralama (fonda): mavzu yoki Wikipedia havolasi bo'yicha (bo'sh — bo'lim navbatidan AI tanlaydi)
  @Post('drafts/generate')
  generateDraft(
    @Request() req: any,
    @Body() body: { topic?: string; categoryId?: number; source?: string },
  ) {
    return this.drafts.startGenerate({
      topic: body?.topic,
      categoryId: body?.categoryId ? +body.categoryId : undefined,
      source:
        body?.source === 'search' || body?.source === 'school'
          ? body.source
          : undefined,
      authorId: req.user?.userId,
    });
  }

  // Fonda yozilayotgan qoralama holati
  @Get('drafts/job')
  draftJob() {
    return { job: this.drafts.getJob() };
  }

  // Muqovani xavfsiz tizim bilan qayta tanlash (AI)
  // AI fakt-tekshiruvi: natija va qayta tekshirish (fonda; natija GET bilan)
  @Get('articles/:id/fact-check')
  factCheck(@Param('id') id: string) {
    return this.drafts.factCheckStatus(+id);
  }

  @Post('articles/:id/fact-check')
  factRecheck(@Param('id') id: string) {
    return this.drafts.factRecheck(+id);
  }

  @Post('articles/:id/cover/regenerate')
  regenerateCover(@Param('id') id: string) {
    return this.drafts.regenerateCover(+id);
  }

  // Maqolalar seriyasi: ro'yxat (qoralama qismlar va navbatdagilar bilan), CRUD,
  // AI reja va rejani kunlik navbatga qo'shish
  @Get('series')
  seriesList() {
    return this.series.adminList();
  }

  @Post('series')
  seriesCreate(@Body() body: { title?: string; description?: string }) {
    return this.series.create(body);
  }

  @Put('series/:id')
  seriesUpdate(
    @Param('id') id: string,
    @Body()
    body: { title?: string; description?: string; articleIds?: number[] },
  ) {
    return this.series.update(+id, body);
  }

  @Delete('series/:id')
  seriesRemove(@Param('id') id: string) {
    return this.series.remove(+id);
  }

  // AI: mavjud maqolalardan seriya yig'ish / yangi seriya boshlash (darhol)
  @Post('series/auto/existing')
  seriesAutoExisting() {
    return this.drafts.seriesFromExisting();
  }

  @Post('series/auto/new')
  async seriesAutoNew() {
    return { created: await this.drafts.maybeAutoSeries(true) };
  }

  @Post('series/:id/plan')
  seriesPlan(@Param('id') id: string, @Body() body: { parts?: number }) {
    return this.series.plan(+id, Number(body?.parts) || 4);
  }

  @Post('series/:id/enqueue')
  seriesEnqueue(@Param('id') id: string, @Body() body: { parts?: unknown }) {
    return this.series.enqueue(+id, body?.parts);
  }

  // Telegram kanalda "Kun savoli": holat, sozlash (yoqish, soat), hozir yuborish
  @Get('channel-quiz')
  channelQuizStatus() {
    return this.channelQuiz.status();
  }

  @Put('channel-quiz')
  channelQuizUpdate(@Body() body: { enabled?: boolean; hour?: number }) {
    return this.channelQuiz.update(body ?? {});
  }

  @Post('channel-quiz/send')
  async channelQuizSend() {
    try {
      return await this.channelQuiz.sendNow();
    } catch (err: any) {
      throw new BadRequestException(err?.message ?? 'Yuborilmadi');
    }
  }

  // "Haftaning bilimdoni": holat, yoqish/o'chirish, shaxsiy chatga sinov
  @Get('champion')
  championStatus() {
    return this.champion.status();
  }

  @Put('champion')
  championUpdate(@Body() body: { enabled?: boolean }) {
    return this.champion.update(body ?? {});
  }

  @Post('champion/preview')
  async championPreview() {
    try {
      return await this.champion.previewToAdmin();
    } catch (err: any) {
      throw new BadRequestException(err?.message ?? 'Yuborilmadi');
    }
  }

  // Maktab bo'limi: belgilangan maqolalar; fan/sinfni o'zgartirish,
  // /maktab'dan olib tashlash (hidden) yoki qaytarish, yangi maqola qo'shish
  @Get('school')
  schoolList() {
    return this.school.adminList();
  }

  // Seshanba/payshanba/yakshanba maqolalari uchun mavzular navbati
  @Get('school/queue')
  schoolQueue() {
    return this.school.queueView();
  }

  @Post('school/queue')
  schoolQueueAction(@Body() body: { action?: string; topic?: string }) {
    return this.school.queueAction(body?.action, body?.topic);
  }

  @Put('school/:articleId')
  schoolSave(
    @Param('articleId') articleId: string,
    @Body() body: { subject?: string; grade?: number | null; hidden?: boolean },
  ) {
    return this.school.adminSave(+articleId, body ?? {});
  }

  // Adminga shaxsiy Telegram xabarlari: holat, ulash, tekshirish, sinov, uzish
  @Get('alerts/telegram')
  alertsStatus() {
    return this.alerts.status();
  }

  @Post('alerts/telegram/link')
  alertsLink() {
    return this.alerts.createLink();
  }

  @Post('alerts/telegram/check')
  alertsCheck() {
    return this.alerts.checkLink();
  }

  @Post('alerts/telegram/test')
  async alertsTest() {
    return {
      sent: await this.alerts.send(
        '🔔 <b>Sinov xabari</b>\n\nBilim Manba admin xabarlari ishlayapti.',
      ),
    };
  }

  @Delete('alerts/telegram')
  alertsUnlink() {
    return this.alerts.unlink();
  }

  // Audio maqolalar (Gemini TTS): holat, sozlama, ovoz namunasi, bitta maqola
  @Get('audio')
  audioStatus() {
    return this.audio.status();
  }

  @Put('audio')
  audioSettings(
    @Body() body: { enabled?: boolean; voice?: string; telegram?: boolean },
  ) {
    return this.audio.settings(body ?? {});
  }

  @Post('audio/sample')
  audioSample(@Body() body: { voice?: string }) {
    return this.audio.sample(String(body?.voice ?? ''));
  }

  // Avtomatik qisqa video (Telegram + Instagram Reels): holat va sozlamalar
  @Get('video-auto')
  videoAutoStatus() {
    return this.video.status();
  }

  @Put('video-auto')
  videoAutoSettings(
    @Body() body: { enabled?: boolean; telegram?: boolean; instagram?: boolean },
  ) {
    return this.video.settings(body ?? {});
  }

  // Joylanmay qolgan videoni hozir qayta joylash (video GitHub'da yasaladi)
  @Post('video-auto/run')
  videoAutoRun() {
    return this.video.runNow();
  }

  // Qisqa video uchun ma'lumot (matn, muqova, audio davomiyligi)
  @Get('video/:id')
  videoSource(@Param('id') id: string) {
    return this.audio.videoSource(+id);
  }

  // Video uchun audio fayl (brauzer R2'dan to'g'ridan-to'g'ri ololmaydi)
  @Get('video/:id/audio')
  @Header('Content-Type', 'audio/mpeg')
  @Header('Cache-Control', 'no-store')
  async videoAudio(@Param('id') id: string) {
    return new StreamableFile(await this.audio.audioBytes(+id));
  }

  // Navbatni hozir ishga tushirish (pauza va kunlik limitga qaramay, fonda)
  @Post('audio/run')
  audioRun() {
    return this.audio.runNow();
  }

  // Bitta maqolani hozir ovozlashtirish (fonda — 1–5 daqiqa; Cloudflare 100 s da uzadi)
  @Post('audio/generate/:id')
  audioGenerate(@Param('id') id: string) {
    void this.audio
      .generateFor(Number(id))
      .catch((err) => this.audioLogger.warn(`Audio (${id}): ${err?.message}`));
    return { started: true };
  }

  // Email: pochta ishlayaptimi, obunachilar soni, oxirgi tarqatma natijasi
  @Get('mail')
  async mailStatus() {
    const [mail, digest] = await Promise.all([
      this.publishing.mailStatus(),
      this.digest.status().catch(() => null),
    ]);
    return { ...mail, digest };
  }

  // Haftalik dayjest: yoqish/o'chirish
  @Put('mail/digest')
  digestToggle(@Body() body: { enabled?: boolean }) {
    return this.digest.setEnabled(body?.enabled !== false);
  }

  // Kanal posti ko'rinishini sinash: eng so'nggi maqola posti adminning
  // shaxsiy Telegram chatiga (kanalga emas) yuboriladi
  @Post('telegram/preview')
  async telegramPreview() {
    const a = await this.articleModel.findOne({
      where: { status: 'published' },
      order: [['createdAt', 'DESC']],
      include: [{ model: Category, attributes: ['name'] }],
    });
    if (!a) throw new BadRequestException("Chop etilgan maqola yo'q");
    try {
      const plain: any = a.get({ plain: true });
      return await this.alerts.previewPost(plain);
    } catch (err: any) {
      throw new BadRequestException(String(err?.message ?? err).slice(0, 300));
    }
  }

  // Sinov xati — adminning o'z emailiga
  @Post('mail/test')
  async mailTest(@Request() req: any) {
    try {
      await this.mailer.sendTest(req.user.email);
      return { sent: true, to: req.user.email };
    } catch (err: any) {
      throw new BadRequestException(
        `Xat yuborilmadi: ${String(err?.message ?? err).slice(0, 300)}`,
      );
    }
  }

  // Eng so'nggi maqola xatini obunachilarga qayta yuborish (avval ketmagan bo'lsa)
  @Post('mail/resend-latest')
  async mailResendLatest() {
    try {
      return await this.publishing.resendLatestNewsletter();
    } catch (err: any) {
      throw new BadRequestException(err?.message ?? 'Yuborilmadi');
    }
  }

  // Kino: navbatdagi filmlar (har kuni bittadan) va haftalik kino maqolasi
  @Get('kino')
  kinoSettings() {
    return this.drafts.getKinoSettings();
  }

  @Put('kino')
  updateKinoSettings(@Body() body: { daily?: boolean; queue?: string[] }) {
    return this.drafts.updateKinoSettings(body);
  }

  @Post('kino/run')
  runKino() {
    return this.drafts.runKinoNow();
  }

  // Qidiruv uchun boyitish: 2-sahifadagi maqolaga yangi bo'limlar va savol-javob (fonda)
  @Post('enrich')
  enrich(@Body() body: { slug?: string; queries?: string[] }) {
    const slug = String(body?.slug ?? '').trim().slice(0, 300);
    if (!slug) throw new BadRequestException("Maqola ko'rsatilmagan");
    const queries = Array.isArray(body?.queries) ? body.queries.map(String) : [];
    void this.drafts
      .enrichArticle(slug, queries)
      // Matn o'zgardi — eski audio mos emas, navbatda qayta yaratiladi
      .then((r) => this.audio.invalidate(r.articleId))
      .catch((err) => this.audioLogger.warn(`Boyitish (${slug}): ${err?.message}`));
    return { started: true };
  }

  @Get('enrich')
  enrichStatus(@Query('slug') slug: string) {
    return this.drafts.enrichStatus(String(slug ?? ''));
  }

  // Sport: har kuni bitta maqola (navbat yoki AI tanlagan), soat 20:00 da
  @Get('sport')
  sportSettings() {
    return this.drafts.getSportSettings();
  }

  @Put('sport')
  updateSportSettings(
    @Body() body: { daily?: boolean; queue?: string[]; days?: number[] },
  ) {
    return this.drafts.updateSportSettings(body);
  }

  @Post('sport/run')
  runSport() {
    return this.drafts.runSportNow();
  }

  // Kunlik AI qoralama sozlamalari va mavzular navbati
  @Get('drafts/settings')
  draftSettings() {
    return this.drafts.getSettings();
  }

  @Put('drafts/settings')
  updateDraftSettings(
    @Body()
    body: {
      daily?: boolean;
      topics?: string[];
      autoSeries?: boolean;
      autoPublish?: boolean;
    },
  ) {
    return this.drafts.updateSettings(body);
  }

  // Maqola o'chirish
  @Delete('articles/:id')
  deleteArticle(@Param('id') id: string) {
    return this.adminService.deleteArticle(+id);
  }

  // Barcha kategoriyalar
  @Get('categories')
  getCategories() {
    return this.adminService.getCategories();
  }

  // Kategoriya qo'shish
  @Post('categories')
  createCategory(@Body() dto: any) {
    return this.adminService.createCategory(dto);
  }

  // Kategoriya yangilash
  @Put('categories/:id')
  updateCategory(@Param('id') id: string, @Body() dto: any) {
    return this.adminService.updateCategory(+id, dto);
  }

  // Kategoriya o'chirish
  @Delete('categories/:id')
  deleteCategory(@Param('id') id: string) {
    return this.adminService.deleteCategory(+id);
  }

  @Post('upload/image')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 6 * 1024 * 1024, files: 1 },
    }),
  )
  uploadImage(@UploadedFile() file: Express.Multer.File) {
    return this.adminService.uploadImage(file);
  }

  // Maqolaga fayl (kitob, hujjat) biriktirish
  @Post('upload/file')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 40 * 1024 * 1024, files: 1 },
    }),
  )
  uploadFile(@UploadedFile() file: Express.Multer.File) {
    return this.adminService.uploadFile(file);
  }

  // Content upload
  @Post('upload/content')
  uploadContent(@Body() body: { text: string; filename: string }) {
    return this.adminService.uploadContent(body.text, body.filename);
  }

  // Maqola olish
  @Get('articles/:id')
  getArticle(@Param('id') id: string) {
    return this.adminService.getArticle(+id);
  }
}
