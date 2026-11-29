import { Module } from '@nestjs/common';
import { AudioModule } from '../audio/audio.module';
import { CloudflareModule } from '../cloudflare/cloudflare.module';
import { PublishingModule } from '../publishing/publishing.module';
import { VideoService } from './video.service';

@Module({
  imports: [AudioModule, CloudflareModule, PublishingModule],
  providers: [VideoService],
  exports: [VideoService],
})
export class VideoModule {}
