import { Module } from '@nestjs/common';
import { AudioModule } from '../audio/audio.module';
import { CloudflareModule } from '../cloudflare/cloudflare.module';
import { PublishingModule } from '../publishing/publishing.module';
import { VideoService } from './video.service';
import { VideoWorkerController } from './video-worker.controller';

@Module({
  imports: [AudioModule, CloudflareModule, PublishingModule],
  providers: [VideoService],
  controllers: [VideoWorkerController],
  exports: [VideoService],
})
export class VideoModule {}
