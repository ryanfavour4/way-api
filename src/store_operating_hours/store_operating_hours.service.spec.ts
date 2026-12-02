import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { StoreOperatingHoursService } from './store_operating_hours.service';
import {
  StoreOperatingHours,
  DayOfWeek,
} from './entities/store_operating_hour.entity';
import { Store } from 'src/stores/entities/store.entity';
import { User, UserRole } from 'src/users/entities/users.entity';

describe('StoreOperatingHoursService', () => {
  let service: StoreOperatingHoursService;
  let hoursRepo: jest.Mocked<Partial<Repository<StoreOperatingHours>>>;
  let storeRepo: jest.Mocked<Partial<Repository<Store>>>;

  const mockMerchantUser: User = {
    id: 10,
    role: UserRole.MERCHANT,
    fullname: 'Merchant Joe',
    email: 'joe@example.com',
    created_at: new Date(),
    updated_at: new Date(),
  } as User;

  const mockOtherMerchant: User = {
    id: 20,
    role: UserRole.MERCHANT,
    fullname: 'Other Merchant',
    email: 'other@example.com',
    created_at: new Date(),
    updated_at: new Date(),
  } as User;

  const mockAdminUser: User = {
    id: 99,
    role: UserRole.ADMIN,
    fullname: 'Admin Jane',
    email: 'admin@example.com',
    created_at: new Date(),
    updated_at: new Date(),
  } as User;

  const mockStore: Store = {
    id: 1,
    name: 'Joe Electronics',
    merchant_id: 10,
    is_active: true,
    is_open_override: true,
  } as Store;

  beforeEach(async () => {
    hoursRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    };

    storeRepo = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StoreOperatingHoursService,
        {
          provide: getRepositoryToken(StoreOperatingHours),
          useValue: hoursRepo,
        },
        {
          provide: getRepositoryToken(Store),
          useValue: storeRepo,
        },
      ],
    }).compile();

    service = module.get<StoreOperatingHoursService>(
      StoreOperatingHoursService,
    );
  });

  describe('Ownership & Access Control', () => {
    it('should throw NotFoundException if store does not exist', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(null);

      await expect(
        service.validateStoreOwnership(999, mockMerchantUser),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if a merchant does not own the store', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      await expect(
        service.validateStoreOwnership(1, mockOtherMerchant),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow the store owner merchant to manage operating hours', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      const result = await service.validateStoreOwnership(1, mockMerchantUser);
      expect(result).toEqual(mockStore);
    });

    it('should allow an administrator to manage hours for any store', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      const result = await service.validateStoreOwnership(1, mockAdminUser);
      expect(result).toEqual(mockStore);
    });
  });

  describe('Time & Closed Validation', () => {
    it('should throw BadRequestException if open_time or close_time missing when not closed', () => {
      expect(() =>
        service.validateTimes(false, undefined, '18:00:00'),
      ).toThrow(BadRequestException);

      expect(() =>
        service.validateTimes(false, '08:00:00', undefined),
      ).toThrow(BadRequestException);
    });

    it('should throw BadRequestException if time format is invalid', () => {
      expect(() =>
        service.validateTimes(false, '8:00', '18:00'),
      ).toThrow(BadRequestException);

      expect(() =>
        service.validateTimes(false, '08:00', '25:00'),
      ).toThrow(BadRequestException);

      expect(() =>
        service.validateTimes(false, 'invalid', '18:00'),
      ).toThrow(BadRequestException);
    });

    it('should throw BadRequestException if open_time is not earlier than close_time', () => {
      expect(() =>
        service.validateTimes(false, '18:00:00', '08:00:00'),
      ).toThrow(BadRequestException);

      expect(() =>
        service.validateTimes(false, '09:00:00', '09:00:00'),
      ).toThrow(BadRequestException);
    });

    it('should normalize and accept valid opening and closing times', () => {
      const result = service.validateTimes(false, '09:00', '17:30');
      expect(result).toEqual({
        is_closed: false,
        open_time: '09:00:00',
        close_time: '17:30:00',
      });
    });

    it('should accept is_closed: true without open_time and close_time', () => {
      const result = service.validateTimes(true, undefined, undefined);
      expect(result).toEqual({
        is_closed: true,
        open_time: undefined,
        close_time: undefined,
      });
    });
  });

  describe('Single-Day Schedule (createOrUpdate)', () => {
    it('should create a new operating hour if none exists for that day', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.findOne as jest.Mock).mockResolvedValue(null);

      const createdEntity = {
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '08:00:00',
        close_time: '18:00:00',
        is_closed: false,
      };

      (hoursRepo.create as jest.Mock).mockReturnValue(createdEntity);
      (hoursRepo.save as jest.Mock).mockResolvedValue(createdEntity);

      const result = await service.createOrUpdate(mockMerchantUser, {
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '08:00',
        close_time: '18:00',
      });

      expect(result).toEqual(createdEntity);
      expect(hoursRepo.create).toHaveBeenCalledWith({
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '08:00:00',
        close_time: '18:00:00',
        is_closed: false,
      });
    });

    it('should update existing operating hour record instead of creating duplicate', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      const existingRecord = {
        id: 5,
        store_id: 1,
        day_of_week: DayOfWeek.TUESDAY,
        open_time: '09:00:00',
        close_time: '17:00:00',
        is_closed: false,
      } as StoreOperatingHours;

      (hoursRepo.findOne as jest.Mock).mockResolvedValue(existingRecord);
      (hoursRepo.save as jest.Mock).mockImplementation(async (r) => r);

      const result = await service.createOrUpdate(mockMerchantUser, {
        store_id: 1,
        day_of_week: DayOfWeek.TUESDAY,
        is_closed: true,
      });

      expect(result.id).toBe(5);
      expect(result.is_closed).toBe(true);
      expect(result.open_time).toBeUndefined();
      expect(result.close_time).toBeUndefined();
      expect(hoursRepo.create).not.toHaveBeenCalled();
      expect(hoursRepo.save).toHaveBeenCalledWith(existingRecord);
    });
  });

  describe('Full Weekly Schedule (setWeeklySchedule)', () => {
    it('should throw BadRequestException if hours array is empty', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      await expect(
        service.setWeeklySchedule(1, mockMerchantUser, { hours: [] }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if duplicate schedule provided for the same day', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      await expect(
        service.setWeeklySchedule(1, mockMerchantUser, {
          hours: [
            { day_of_week: DayOfWeek.MONDAY, open_time: '08:00', close_time: '17:00' },
            { day_of_week: DayOfWeek.MONDAY, is_closed: true },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should successfully set and return the weekly schedule', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.findOne as jest.Mock).mockResolvedValue(null);
      (hoursRepo.create as jest.Mock).mockImplementation((data) => data);
      (hoursRepo.save as jest.Mock).mockImplementation(async (data) => data);

      const mockSavedHours = [
        { id: 2, store_id: 1, day_of_week: DayOfWeek.TUESDAY, open_time: '08:00:00', close_time: '18:00:00', is_closed: false },
        { id: 1, store_id: 1, day_of_week: DayOfWeek.MONDAY, open_time: '08:00:00', close_time: '18:00:00', is_closed: false },
      ] as StoreOperatingHours[];

      (hoursRepo.find as jest.Mock).mockResolvedValue(mockSavedHours);

      const result = await service.setWeeklySchedule(1, mockMerchantUser, {
        hours: [
          { day_of_week: DayOfWeek.MONDAY, open_time: '08:00', close_time: '18:00' },
          { day_of_week: DayOfWeek.TUESDAY, open_time: '08:00', close_time: '18:00' },
        ],
      });

      expect(result).toHaveLength(2);
      expect(result[0].day_of_week).toBe(DayOfWeek.MONDAY);
      expect(result[1].day_of_week).toBe(DayOfWeek.TUESDAY);
    });
  });

  describe('Store Hours Retrieval (getStoreHours)', () => {
    it('should throw NotFoundException if store does not exist', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(null);

      await expect(service.getStoreHours(999)).rejects.toThrow(NotFoundException);
    });

    it('should return hours sorted Monday through Sunday', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      const unsorted = [
        { id: 7, store_id: 1, day_of_week: DayOfWeek.SUNDAY, is_closed: true },
        { id: 1, store_id: 1, day_of_week: DayOfWeek.MONDAY, open_time: '08:00:00', close_time: '18:00:00', is_closed: false },
        { id: 3, store_id: 1, day_of_week: DayOfWeek.WEDNESDAY, open_time: '08:00:00', close_time: '18:00:00', is_closed: false },
      ] as StoreOperatingHours[];

      (hoursRepo.find as jest.Mock).mockResolvedValue(unsorted);

      const result = await service.getStoreHours(1);

      expect(result[0].day_of_week).toBe(DayOfWeek.MONDAY);
      expect(result[1].day_of_week).toBe(DayOfWeek.WEDNESDAY);
      expect(result[2].day_of_week).toBe(DayOfWeek.SUNDAY);
    });
  });

  describe('Real-Time Open / Closed Calculation (isStoreOpen)', () => {
    it('should return is_open: false if store is inactive', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue({
        ...mockStore,
        is_active: false,
      });

      const result = await service.isStoreOpen(1);
      expect(result.is_open).toBe(false);
      expect(result.message).toContain('inactive');
    });

    it('should return is_open: false if store has manual override closed', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue({
        ...mockStore,
        is_open_override: false,
      });

      const result = await service.isStoreOpen(1);
      expect(result.is_open).toBe(false);
      expect(result.message).toContain('override');
    });

    it('should return is_open: false if no schedule configured for today', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.findOne as jest.Mock).mockResolvedValue(null);

      const result = await service.isStoreOpen(1);
      expect(result.is_open).toBe(false);
      expect(result.message).toContain('No operating schedule');
    });

    it('should return is_open: false if today is marked as closed', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.findOne as jest.Mock).mockResolvedValue({
        id: 7,
        store_id: 1,
        day_of_week: DayOfWeek.SUNDAY,
        is_closed: true,
      });

      // Reference date: Sunday
      const sundayDate = new Date('2026-11-29T12:00:00');
      const result = await service.isStoreOpen(1, sundayDate);

      expect(result.is_open).toBe(false);
      expect(result.message).toContain('closed on sundays');
    });

    it('should return is_open: true when current time is within open window', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.findOne as jest.Mock).mockResolvedValue({
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '08:00:00',
        close_time: '18:00:00',
        is_closed: false,
      });

      // Reference date: Monday at 14:30
      const mondayAfternoon = new Date('2026-11-23T14:30:00');
      const result = await service.isStoreOpen(1, mondayAfternoon);

      expect(result.is_open).toBe(true);
      expect(result.message).toBe('Store is currently open');
    });

    it('should return is_open: false when current time is before open window', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.findOne as jest.Mock).mockResolvedValue({
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '09:00:00',
        close_time: '18:00:00',
        is_closed: false,
      });

      // Reference date: Monday at 07:45
      const mondayEarly = new Date('2026-11-23T07:45:00');
      const result = await service.isStoreOpen(1, mondayEarly);

      expect(result.is_open).toBe(false);
      expect(result.message).toContain('opens at');
    });

    it('should return is_open: false when current time is after close window', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.findOne as jest.Mock).mockResolvedValue({
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '09:00:00',
        close_time: '18:00:00',
        is_closed: false,
      });

      // Reference date: Monday at 19:30
      const mondayNight = new Date('2026-11-23T19:30:00');
      const result = await service.isStoreOpen(1, mondayNight);

      expect(result.is_open).toBe(false);
      expect(result.message).toContain('closed at');
    });
  });

  describe('Update by ID (update)', () => {
    it('should throw ForbiddenException if user does not own store', async () => {
      (hoursRepo.findOne as jest.Mock).mockResolvedValue({
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '08:00:00',
        close_time: '18:00:00',
        is_closed: false,
      });
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      await expect(
        service.update(1, mockOtherMerchant, { is_closed: true }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should successfully update operating hour record', async () => {
      const existing = {
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
        open_time: '08:00:00',
        close_time: '18:00:00',
        is_closed: false,
      } as StoreOperatingHours;

      (hoursRepo.findOne as jest.Mock).mockResolvedValue(existing);
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.save as jest.Mock).mockImplementation(async (r) => r);

      const result = await service.update(1, mockMerchantUser, {
        open_time: '10:00',
        close_time: '20:00',
      });

      expect(result.open_time).toBe('10:00:00');
      expect(result.close_time).toBe('20:00:00');
      expect(hoursRepo.save).toHaveBeenCalled();
    });
  });

  describe('Delete by ID (remove)', () => {
    it('should throw ForbiddenException if user does not own store', async () => {
      (hoursRepo.findOne as jest.Mock).mockResolvedValue({
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
      });
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);

      await expect(
        service.remove(1, mockOtherMerchant),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should successfully delete operating hour record', async () => {
      (hoursRepo.findOne as jest.Mock).mockResolvedValue({
        id: 1,
        store_id: 1,
        day_of_week: DayOfWeek.MONDAY,
      });
      (storeRepo.findOne as jest.Mock).mockResolvedValue(mockStore);
      (hoursRepo.delete as jest.Mock).mockResolvedValue({ affected: 1 });

      const result = await service.remove(1, mockMerchantUser);
      expect(result.message).toContain('removed successfully');
      expect(hoursRepo.delete).toHaveBeenCalledWith(1);
    });
  });
});
