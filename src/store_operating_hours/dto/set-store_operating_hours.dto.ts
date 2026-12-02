import {
  IsArray,
  IsNotEmpty,
} from 'class-validator';
import { DayOfWeek } from '../entities/store_operating_hour.entity';

export interface OperatingHourScheduleItem {
  day_of_week: DayOfWeek;
  is_closed?: boolean;
  open_time?: string;
  close_time?: string;
}

export class SetStoreOperatingHoursDto {
  @IsArray({ message: 'hours must be an array of operating schedules' })
  @IsNotEmpty({ message: 'hours array cannot be empty' })
  hours!: OperatingHourScheduleItem[];
}
