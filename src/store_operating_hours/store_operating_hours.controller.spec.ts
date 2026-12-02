import { Test, TestingModule } from '@nestjs/testing';
import { StoreOperatingHoursController } from './store_operating_hours.controller';
import { StoreOperatingHoursService } from './store_operating_hours.service';
import { DayOfWeek } from './entities/store_operating_hour.entity';
import { JwtAuthGuard } from 'src/auth/guard/auth.guard';
import { RolesGuard } from 'src/auth/guard/roles.guard';
import { ROLES_KEY } from 'src/auth/decorator/roles.decorator';
import { User, UserRole } from 'src/users/entities/users.entity';

describe('StoreOperatingHoursController', () => {
  let controller: StoreOperatingHoursController;
  let service: jest.Mocked<Partial<StoreOperatingHoursService>>;

  const mockUser: User = {
    id: 10,
    role: UserRole.MERCHANT,
    email: 'merchant@example.com',
  } as User;

  beforeEach(async () => {
    service = {
      createOrUpdate: jest.fn(),
      setWeeklySchedule: jest.fn(),
      getStoreHours: jest.fn(),
      isStoreOpen: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StoreOperatingHoursController],
      providers: [
        {
          provide: StoreOperatingHoursService,
          useValue: service,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<StoreOperatingHoursController>(
      StoreOperatingHoursController,
    );
  });

  describe('Public Endpoints', () => {
    it('GET /store-operating-hours/store/:storeId should delegate to service.getStoreHours', async () => {
      const mockHours = [{ id: 1, store_id: 1, day_of_week: DayOfWeek.MONDAY }] as any;
      (service.getStoreHours as jest.Mock).mockResolvedValue(mockHours);

      const result = await controller.getStoreHours(1);
      expect(result).toEqual(mockHours);
      expect(service.getStoreHours).toHaveBeenCalledWith(1);
    });

    it('GET /store-operating-hours/store/:storeId/is-open should delegate to service.isStoreOpen', async () => {
      const mockStatus = { store_id: 1, is_open: true, message: 'Store is currently open' } as any;
      (service.isStoreOpen as jest.Mock).mockResolvedValue(mockStatus);

      const result = await controller.isStoreOpen(1);
      expect(result).toEqual(mockStatus);
      expect(service.isStoreOpen).toHaveBeenCalledWith(1);
    });

    it('GET /store-operating-hours/store/:storeId/status should delegate to service.isStoreOpen', async () => {
      const mockStatus = { store_id: 1, is_open: true, message: 'Store is currently open' } as any;
      (service.isStoreOpen as jest.Mock).mockResolvedValue(mockStatus);

      const result = await controller.getStoreStatus(1);
      expect(result).toEqual(mockStatus);
      expect(service.isStoreOpen).toHaveBeenCalledWith(1);
    });

    it('GET /store-operating-hours/:id should delegate to service.findOne', async () => {
      const mockHour = { id: 5, store_id: 1, day_of_week: DayOfWeek.FRIDAY } as any;
      (service.findOne as jest.Mock).mockResolvedValue(mockHour);

      const result = await controller.findOne(5);
      expect(result).toEqual(mockHour);
      expect(service.findOne).toHaveBeenCalledWith(5);
    });
  });

  describe('Protected Endpoints - Guard & Role Metadata', () => {
    it('POST /store-operating-hours should enforce JwtAuthGuard, RolesGuard and MERCHANT/ADMIN roles', () => {
      const guards = Reflect.getMetadata('__guards__', controller.create);
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);

      const roles = Reflect.getMetadata(ROLES_KEY, controller.create);
      expect(roles).toEqual([UserRole.MERCHANT, UserRole.ADMIN]);
    });

    it('PUT /store-operating-hours/store/:storeId should enforce JwtAuthGuard, RolesGuard and MERCHANT/ADMIN roles', () => {
      const guards = Reflect.getMetadata('__guards__', controller.setWeeklySchedule);
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);

      const roles = Reflect.getMetadata(ROLES_KEY, controller.setWeeklySchedule);
      expect(roles).toEqual([UserRole.MERCHANT, UserRole.ADMIN]);
    });

    it('PATCH /store-operating-hours/:id should enforce JwtAuthGuard, RolesGuard and MERCHANT/ADMIN roles', () => {
      const guards = Reflect.getMetadata('__guards__', controller.update);
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);

      const roles = Reflect.getMetadata(ROLES_KEY, controller.update);
      expect(roles).toEqual([UserRole.MERCHANT, UserRole.ADMIN]);
    });

    it('DELETE /store-operating-hours/:id should enforce JwtAuthGuard, RolesGuard and MERCHANT/ADMIN roles', () => {
      const guards = Reflect.getMetadata('__guards__', controller.remove);
      expect(guards).toContain(JwtAuthGuard);
      expect(guards).toContain(RolesGuard);

      const roles = Reflect.getMetadata(ROLES_KEY, controller.remove);
      expect(roles).toEqual([UserRole.MERCHANT, UserRole.ADMIN]);
    });
  });

  describe('Protected Endpoints - Delegation', () => {
    it('POST /store-operating-hours should delegate to service.createOrUpdate with user context', async () => {
      const dto = { store_id: 1, day_of_week: DayOfWeek.MONDAY, open_time: '08:00', close_time: '18:00' };
      (service.createOrUpdate as jest.Mock).mockResolvedValue({ id: 1, ...dto } as any);

      const result = await controller.create({ user: mockUser }, dto);
      expect(service.createOrUpdate).toHaveBeenCalledWith(mockUser, dto);
      expect(result).toHaveProperty('id', 1);
    });

    it('PUT /store-operating-hours/store/:storeId should delegate to service.setWeeklySchedule', async () => {
      const dto = { hours: [{ day_of_week: DayOfWeek.MONDAY, open_time: '08:00', close_time: '18:00' }] };
      (service.setWeeklySchedule as jest.Mock).mockResolvedValue([] as any);

      await controller.setWeeklySchedule(1, { user: mockUser }, dto);
      expect(service.setWeeklySchedule).toHaveBeenCalledWith(1, mockUser, dto);
    });

    it('PATCH /store-operating-hours/:id should delegate to service.update', async () => {
      const dto = { is_closed: true };
      (service.update as jest.Mock).mockResolvedValue({ id: 2, ...dto } as any);

      const result = await controller.update(2, { user: mockUser }, dto);
      expect(service.update).toHaveBeenCalledWith(2, mockUser, dto);
      expect(result).toHaveProperty('id', 2);
    });

    it('DELETE /store-operating-hours/:id should delegate to service.remove', async () => {
      (service.remove as jest.Mock).mockResolvedValue({ message: 'removed' } as any);

      const result = await controller.remove(3, { user: mockUser });
      expect(service.remove).toHaveBeenCalledWith(3, mockUser);
      expect(result).toHaveProperty('message', 'removed');
    });
  });
});
