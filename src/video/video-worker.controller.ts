import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { VideoService } from './video.service';

/**
 * GitHub Actions video ishchisi uchun (JWT emas — env VIDEO_WORKER_TOKEN,
 * sarlavha x-worker-token). MP4 xom holda keladi (main.ts: express.raw).
 */
@Controller('video-worker')
export class VideoWorkerController {
  constructor(private readonly video: VideoService) {}

  @Get('next')
  async next(@Headers('x-worker-token') token: string) {
    this.video.checkWorker(token);
    return { job: await this.video.nextJob() };
  }

  @Post(':id')
  @HttpCode(200)
  async upload(
    @Headers('x-worker-token') token: string,
    @Param('id') id: string,
    @Query('seconds') seconds: string,
    @Req() req: any,
  ) {
    this.video.checkWorker(token);
    return this.video.acceptVideo(+id, req.body, Number(seconds));
  }

  @Post(':id/fail')
  @HttpCode(200)
  async fail(
    @Headers('x-worker-token') token: string,
    @Param('id') id: string,
    @Body() body: { error?: string },
  ) {
    this.video.checkWorker(token);
    return this.video.workerFailed(+id, String(body?.error ?? ''));
  }
}
