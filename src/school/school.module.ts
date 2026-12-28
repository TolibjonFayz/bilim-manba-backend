import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SchoolService } from './school.service';

// Ochiq: /maktab sahifasi uchun maqolalar
@ApiTags('School')
@Controller('school')
export class SchoolController {
  constructor(private school: SchoolService) {}

  @ApiOperation({ summary: "Maktab o'quvchilari uchun maqolalar" })
  @Get('all')
  findAll() {
    return this.school.listPublic();
  }

  @ApiOperation({ summary: "Darslik mavzulari ro'yxati (fan + sinf); yo'q bo'lsa — syllabus: null" })
  @Get('syllabus')
  async syllabus(@Query('subject') subject?: string, @Query('grade') grade?: string) {
    return {
      syllabus: await this.school.syllabus(
        String(subject ?? '').slice(0, 60),
        Number(grade) || null,
      ),
    };
  }
}

@Module({
  providers: [SchoolService],
  controllers: [SchoolController],
  exports: [SchoolService],
})
export class SchoolModule {}
