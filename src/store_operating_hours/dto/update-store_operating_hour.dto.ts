import {
  IsEnum,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';
import { DayOfWeek } from '../entities/store_operating_hour.entity';

export class UpdateStoreOperatingHourDto {
  @IsEnum(DayOfWeek, {
    message:
      'day_of_week must be one of: monday, tuesday, wednesday, thursday, friday, saturday, sunday',
  })
  @IsOptional()
  day_of_week?: DayOfWeek;

  @IsBoolean()
  @IsOptional()
  is_closed?: boolean;

  @IsString()
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, {
    message: 'open_time must be in HH:mm or HH:mm:ss format',
  })
  open_time?: string;

  @IsString()
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, {
    message: 'close_time must be in HH:mm or HH:mm:ss format',
  })
  close_time?: string;
}
