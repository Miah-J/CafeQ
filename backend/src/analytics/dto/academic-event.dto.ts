import {
  IsIn,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreateAcademicEventDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsIn(['EXAM_WEEK', 'SEMESTER_BREAK'])
  eventType: string;

  @Matches(DATE, { message: 'startDate must be a date like 2026-02-01' })
  startDate: string;

  @Matches(DATE, { message: 'endDate must be a date like 2026-02-01' })
  endDate: string;
}
