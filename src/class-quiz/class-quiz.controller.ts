import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtGuard } from '../auth/guards/optional-jwt.guard';
import { RateLimit } from '../common/rate-limit';
import { ClassQuizService } from './class-quiz.service';

@ApiTags('Sinf bilan test')
@Controller('class-quiz')
export class ClassQuizController {
  constructor(private readonly classes: ClassQuizService) {}

  @ApiOperation({ summary: "O'qituvchi: maqola testidan sinf havolasi yaratish" })
  @ApiBearerAuth()
  @RateLimit(30, 3600, "Juda ko'p havola yaratildi — keyinroq urinib ko'ring")
  @UseGuards(JwtAuthGuard)
  @Post()
  create(@Body() body: { slug?: string; name?: string }, @Request() req: any) {
    return this.classes.create(req.user.userId, body ?? {});
  }

  @ApiOperation({ summary: "O'qituvchi: mening sinf havolalarim" })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('mine')
  mine(@Request() req: any) {
    return this.classes.mine(req.user.userId);
  }

  @ApiOperation({ summary: "O'quvchi sahifasi: sinf va savollar (javobsiz)" })
  @RateLimit(120, 60)
  @Get(':code')
  info(@Param('code') code: string) {
    return this.classes.publicInfo(code);
  }

  @ApiOperation({ summary: "O'quvchi: javoblarni yuborish (bir qurilmadan bir marta)" })
  @RateLimit(20, 600, "Juda ko'p urinish — birozdan keyin qayta yuboring")
  @UseGuards(OptionalJwtGuard)
  @Post(':code/submit')
  submit(
    @Param('code') code: string,
    @Body() body: { student?: string; device?: string; answers?: number[] },
    @Request() req: any,
  ) {
    return this.classes.submit(code, body ?? {}, req.user?.userId);
  }

  @ApiOperation({ summary: "O'qituvchi: sinf natijalari" })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get(':code/results')
  results(@Param('code') code: string, @Request() req: any) {
    return this.classes.results(code, req.user);
  }

  @ApiOperation({ summary: "O'qituvchi: sinf havolasini o'chirish" })
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete(':code')
  remove(@Param('code') code: string, @Request() req: any) {
    return this.classes.remove(code, req.user);
  }
}
