import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  StoreOperatingHours,
  DayOfWeek,
} from './entities/store_operating_hour.entity';
import { Store } from 'src/stores/entities/store.entity';
import { User, UserRole } from 'src/users/entities/users.entity';
import { CreateStoreOperatingHourDto } from './dto/create-store_operating_hour.dto';
import { UpdateStoreOperatingHourDto } from './dto/update-store_operating_hour.dto';
import { SetStoreOperatingHoursDto } from './dto/set-store_operating_hours.dto';

export interface StoreOpenStatusResponse {
  store_id: number;
  is_open: boolean;
  is_active?: boolean;
  current_day?: DayOfWeek;
  current_time?: string;
  is_open_override?: boolean;
  schedule?: StoreOperatingHours | null;
  message: string;
}

const DAY_ORDER: Record<DayOfWeek, number> = {
  [DayOfWeek.MONDAY]: 1,
  [DayOfWeek.TUESDAY]: 2,
  [DayOfWeek.WEDNESDAY]: 3,
  [DayOfWeek.THURSDAY]: 4,
  [DayOfWeek.FRIDAY]: 5,
  [DayOfWeek.SATURDAY]: 6,
  [DayOfWeek.SUNDAY]: 7,
};

@Injectable()
export class StoreOperatingHoursService {
  constructor(
    @InjectRepository(StoreOperatingHours)
    private readonly hoursRepository: Repository<StoreOperatingHours>,
    @InjectRepository(Store)
    private readonly storeRepository: Repository<Store>,
  ) {}

  /**
   * Helper: Validate merchant ownership or admin privileges for a store
   */
  async validateStoreOwnership(storeId: number, user: User): Promise<Store> {
    const store = await this.storeRepository.findOne({
      where: { id: storeId },
    });

    if (!store) {
      throw new NotFoundException(`Store with ID ${storeId} not found`);
    }

    if (user.role !== UserRole.ADMIN && store.merchant_id !== user.id) {
      throw new ForbiddenException(
        'You do not have permission to manage operating hours for this store',
      );
    }

    return store;
  }

  /**
   * Helper: Validate times and closed status
   */
  validateTimes(
    is_closed?: boolean,
    open_time?: string,
    close_time?: string,
  ): { is_closed: boolean; open_time?: string; close_time?: string } {
    if (is_closed) {
      return { is_closed: true, open_time: undefined, close_time: undefined };
    }

    if (!open_time || !close_time) {
      throw new BadRequestException(
        'open_time and close_time are required when store is not marked as closed',
      );
    }

    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
    if (!timeRegex.test(open_time)) {
      throw new BadRequestException(
        'open_time must be in HH:mm or HH:mm:ss format',
      );
    }
    if (!timeRegex.test(close_time)) {
      throw new BadRequestException(
        'close_time must be in HH:mm or HH:mm:ss format',
      );
    }

    const normOpen = open_time.length === 5 ? `${open_time}:00` : open_time;
    const normClose = close_time.length === 5 ? `${close_time}:00` : close_time;

    if (normOpen >= normClose) {
      throw new BadRequestException('open_time must be earlier than close_time');
    }

    return { is_closed: false, open_time: normOpen, close_time: normClose };
  }

  /**
   * Create or update operating hours for a specific day
   */
  async createOrUpdate(
    user: User,
    dto: CreateStoreOperatingHourDto,
  ): Promise<StoreOperatingHours> {
    await this.validateStoreOwnership(dto.store_id, user);

    const validated = this.validateTimes(
      dto.is_closed,
      dto.open_time,
      dto.close_time,
    );

    let record = await this.hoursRepository.findOne({
      where: {
        store_id: dto.store_id,
        day_of_week: dto.day_of_week,
      },
    });

    if (record) {
      record.is_closed = validated.is_closed;
      record.open_time = validated.open_time;
      record.close_time = validated.close_time;
    } else {
      record = this.hoursRepository.create({
        store_id: dto.store_id,
        day_of_week: dto.day_of_week,
        is_closed: validated.is_closed,
        open_time: validated.open_time,
        close_time: validated.close_time,
      });
    }

    return await this.hoursRepository.save(record);
  }

  /**
   * Set or replace full weekly schedule for a store
   */
  async setWeeklySchedule(
    storeId: number,
    user: User,
    dto: SetStoreOperatingHoursDto,
  ): Promise<StoreOperatingHours[]> {
    await this.validateStoreOwnership(storeId, user);

    if (!dto.hours || !Array.isArray(dto.hours) || dto.hours.length === 0) {
      throw new BadRequestException('Operating hours array cannot be empty');
    }

    const seenDays = new Set<DayOfWeek>();
    const validatedItems: {
      day_of_week: DayOfWeek;
      is_closed: boolean;
      open_time?: string;
      close_time?: string;
    }[] = [];

    const validDays = Object.values(DayOfWeek);

    for (const item of dto.hours) {
      if (!validDays.includes(item.day_of_week)) {
        throw new BadRequestException(
          `Invalid day_of_week: "${item.day_of_week}". Must be one of: ${validDays.join(', ')}`,
        );
      }

      if (seenDays.has(item.day_of_week)) {
        throw new BadRequestException(
          `Duplicate schedule provided for day: ${item.day_of_week}`,
        );
      }
      seenDays.add(item.day_of_week);

      const validated = this.validateTimes(
        item.is_closed,
        item.open_time,
        item.close_time,
      );

      validatedItems.push({
        day_of_week: item.day_of_week,
        is_closed: validated.is_closed,
        open_time: validated.open_time,
        close_time: validated.close_time,
      });
    }

    // Upsert each item
    for (const item of validatedItems) {
      let record = await this.hoursRepository.findOne({
        where: {
          store_id: storeId,
          day_of_week: item.day_of_week,
        },
      });

      if (record) {
        record.is_closed = item.is_closed;
        record.open_time = item.open_time;
        record.close_time = item.close_time;
      } else {
        record = this.hoursRepository.create({
          store_id: storeId,
          day_of_week: item.day_of_week,
          is_closed: item.is_closed,
          open_time: item.open_time,
          close_time: item.close_time,
        });
      }

      await this.hoursRepository.save(record);
    }

    return await this.getStoreHours(storeId);
  }

  /**
   * Get all operating hours for a store sorted Monday to Sunday
   */
  async getStoreHours(storeId: number): Promise<StoreOperatingHours[]> {
    const store = await this.storeRepository.findOne({
      where: { id: storeId },
    });

    if (!store) {
      throw new NotFoundException(`Store with ID ${storeId} not found`);
    }

    const hours = await this.hoursRepository.find({
      where: { store_id: storeId },
    });

    return hours.sort((a, b) => DAY_ORDER[a.day_of_week] - DAY_ORDER[b.day_of_week]);
  }

  /**
   * Evaluate whether a store is currently open right now
   */
  async isStoreOpen(
    storeId: number,
    referenceDate?: Date,
  ): Promise<StoreOpenStatusResponse> {
    const store = await this.storeRepository.findOne({
      where: { id: storeId },
    });

    if (!store) {
      throw new NotFoundException(`Store with ID ${storeId} not found`);
    }

    if (!store.is_active) {
      return {
        store_id: storeId,
        is_open: false,
        is_active: false,
        is_open_override: store.is_open_override,
        message: 'Store is currently inactive',
      };
    }

    if (store.is_open_override === false) {
      return {
        store_id: storeId,
        is_open: false,
        is_active: store.is_active,
        is_open_override: false,
        message: 'Store is temporarily closed by merchant override',
      };
    }

    const now = referenceDate || new Date();
    const dayMap: Record<number, DayOfWeek> = {
      0: DayOfWeek.SUNDAY,
      1: DayOfWeek.MONDAY,
      2: DayOfWeek.TUESDAY,
      3: DayOfWeek.WEDNESDAY,
      4: DayOfWeek.THURSDAY,
      5: DayOfWeek.FRIDAY,
      6: DayOfWeek.SATURDAY,
    };
    const currentDay = dayMap[now.getDay()];

    const hoursStr = String(now.getHours()).padStart(2, '0');
    const minsStr = String(now.getMinutes()).padStart(2, '0');
    const secsStr = String(now.getSeconds()).padStart(2, '0');
    const currentTime = `${hoursStr}:${minsStr}:${secsStr}`;

    const todaySchedule = await this.hoursRepository.findOne({
      where: {
        store_id: storeId,
        day_of_week: currentDay,
      },
    });

    if (!todaySchedule) {
      return {
        store_id: storeId,
        is_open: false,
        is_active: store.is_active,
        current_day: currentDay,
        current_time: currentTime,
        is_open_override: store.is_open_override,
        schedule: null,
        message: 'No operating schedule configured for today',
      };
    }

    if (todaySchedule.is_closed) {
      return {
        store_id: storeId,
        is_open: false,
        is_active: store.is_active,
        current_day: currentDay,
        current_time: currentTime,
        is_open_override: store.is_open_override,
        schedule: todaySchedule,
        message: `Store is closed on ${currentDay}s`,
      };
    }

    if (!todaySchedule.open_time || !todaySchedule.close_time) {
      return {
        store_id: storeId,
        is_open: false,
        is_active: store.is_active,
        current_day: currentDay,
        current_time: currentTime,
        is_open_override: store.is_open_override,
        schedule: todaySchedule,
        message: 'Operating hours are not properly configured for today',
      };
    }

    const openTime =
      todaySchedule.open_time.length === 5
        ? `${todaySchedule.open_time}:00`
        : todaySchedule.open_time;
    const closeTime =
      todaySchedule.close_time.length === 5
        ? `${todaySchedule.close_time}:00`
        : todaySchedule.close_time;

    const isOpen = currentTime >= openTime && currentTime <= closeTime;

    let message: string;
    if (isOpen) {
      message = 'Store is currently open';
    } else if (currentTime < openTime) {
      message = `Store is currently closed (opens at ${openTime})`;
    } else {
      message = `Store is currently closed (closed at ${closeTime})`;
    }

    return {
      store_id: storeId,
      is_open: isOpen,
      is_active: store.is_active,
      current_day: currentDay,
      current_time: currentTime,
      is_open_override: store.is_open_override,
      schedule: todaySchedule,
      message,
    };
  }

  /**
   * Fetch single operating hour record
   */
  async findOne(id: number): Promise<StoreOperatingHours> {
    const hour = await this.hoursRepository.findOne({
      where: { id },
      relations: ['store'],
    });

    if (!hour) {
      throw new NotFoundException(
        `Store operating hour with ID ${id} not found`,
      );
    }

    return hour;
  }

  /**
   * Update an existing operating hour record
   */
  async update(
    id: number,
    user: User,
    dto: UpdateStoreOperatingHourDto,
  ): Promise<StoreOperatingHours> {
    const hour = await this.findOne(id);
    await this.validateStoreOwnership(hour.store_id, user);

    if (dto.day_of_week && dto.day_of_week !== hour.day_of_week) {
      const conflict = await this.hoursRepository.findOne({
        where: {
          store_id: hour.store_id,
          day_of_week: dto.day_of_week,
        },
      });

      if (conflict && conflict.id !== id) {
        throw new BadRequestException(
          `Operating schedule for ${dto.day_of_week} already exists for this store`,
        );
      }
      hour.day_of_week = dto.day_of_week;
    }

    const effectiveClosed =
      dto.is_closed !== undefined ? dto.is_closed : hour.is_closed;
    const effectiveOpen =
      dto.open_time !== undefined ? dto.open_time : hour.open_time;
    const effectiveClose =
      dto.close_time !== undefined ? dto.close_time : hour.close_time;

    const validated = this.validateTimes(
      effectiveClosed,
      effectiveOpen,
      effectiveClose,
    );

    hour.is_closed = validated.is_closed;
    hour.open_time = validated.open_time;
    hour.close_time = validated.close_time;

    return await this.hoursRepository.save(hour);
  }

  /**
   * Remove an operating hour record
   */
  async remove(id: number, user: User): Promise<{ message: string }> {
    const hour = await this.findOne(id);
    await this.validateStoreOwnership(hour.store_id, user);

    await this.hoursRepository.delete(id);

    return {
      message: `Store operating hour with ID ${id} removed successfully`,
    };
  }
}
