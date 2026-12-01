import { Module } from '@nestjs/common';
import { QuizModule } from '../quiz/quiz.module';
import { ClassQuizController } from './class-quiz.controller';
import { ClassQuizService } from './class-quiz.service';

@Module({
  imports: [QuizModule],
  providers: [ClassQuizService],
  controllers: [ClassQuizController],
  exports: [ClassQuizService],
})
export class ClassQuizModule {}
