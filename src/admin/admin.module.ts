import { AudioModule } from '../audio/audio.module';
import { VideoModule } from '../video/video.module';
import { memoryStorage } from 'multer';
import { Module } from '@nestjs/common';
import { AdminService } from './admin.service';
import { Like } from '../likes/models/like.model';
import { User } from '../users/models/user.model';
import { SequelizeModule } from '@nestjs/sequelize';
import { AdminController } from './admin.controller';
import { MailerModule } from 'src/mailer/mailer.module';
import { MulterModule } from '@nestjs/platform-express';
import { Article } from '../articles/models/article.model';
import { Category } from '../categories/models/category.model';
import { CloudflareModule } from '../cloudflare/cloudflare.module';
import { CloudinaryModule } from '../cloudinary/cloudinary.module';
import { ArticleView } from 'src/article-views/models/article-view.model';
import { SubscribersModule } from 'src/subscribers/subscribers.module';
import { NotificationsModule } from 'src/notifications/notifications.module';
import { PublishingModule } from 'src/publishing/publishing.module';
import { DraftsModule } from 'src/drafts/drafts.module';
import { QuizModule } from 'src/quiz/quiz.module';
import { SeriesModule } from 'src/series/series.module';
import { SchoolModule } from 'src/school/school.module';
import { StatsService } from 'src/stats/stats.service';
import { AnalyticsModule } from 'src/analytics/analytics.module';

@Module({
  imports: [
    SequelizeModule.forFeature([User, Article, Category, ArticleView, Like]),
    CloudflareModule,
    CloudinaryModule,
    MulterModule.register({ storage: memoryStorage() }),
    SubscribersModule,
    MailerModule,
    NotificationsModule,
    PublishingModule,
    DraftsModule,
    QuizModule,
    SeriesModule,
    SchoolModule,
    AudioModule,
    VideoModule,
    AnalyticsModule,
  ],
  // SearchConsoleService — DraftsModule'dan (bitta nusxa, umumiy kesh)
  providers: [AdminService, StatsService],
  controllers: [AdminController],
})
export class AdminModule {}
