import { Test, TestingModule } from '@nestjs/testing';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { JwtAuthGuard } from 'src/auth/guard/auth.guard';
import { RolesGuard } from 'src/auth/guard/roles.guard';
import { ROLES_KEY } from 'src/auth/decorator/roles.decorator';
import { User, UserRole } from 'src/users/entities/users.entity';

describe('ProductsController', () => {
  let controller: ProductsController;
  let service: jest.Mocked<Partial<ProductsService>>;
  const reflector = new Reflector();

  const mockMerchant: User = {
    id: 10,
    role: UserRole.MERCHANT,
    email: 'merchant@example.com',
  } as User;

  beforeEach(async () => {
    service = {
      create: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      findByStore: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [
        {
          provide: ProductsService,
          useValue: service,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ProductsController>(ProductsController);
  });

  describe('Public Endpoints', () => {
    it('7. should expose GET /products, GET /products/:id and GET /stores/:storeId/products without guards or roles', async () => {
      for (const handler of [
        controller.findAll,
        controller.findOne,
        controller.findByStore,
      ]) {
        expect(Reflect.getMetadata('__guards__', handler)).toBeUndefined();
        expect(Reflect.getMetadata(ROLES_KEY, handler)).toBeUndefined();
      }

      const paginated = {
        data: [],
        meta: { itemsPerPage: 20, totalItems: 0, currentPage: 1, totalPages: 0 },
        links: { current: 'http://localhost/products' },
      };
      (service.findAll as jest.Mock).mockResolvedValue(paginated);
      (service.findOne as jest.Mock).mockResolvedValue({ id: 1 });
      (service.findByStore as jest.Mock).mockResolvedValue(paginated);

      const query = { path: 'products', search: 'phone' };
      expect(await controller.findAll(query)).toEqual(paginated);
      expect(service.findAll).toHaveBeenCalledWith(query);

      expect(await controller.findOne(1)).toEqual({ id: 1 });
      expect(service.findOne).toHaveBeenCalledWith(1);

      const storeQuery = { path: 'stores/3/products', page: 1 };
      expect(await controller.findByStore(3, storeQuery)).toEqual(paginated);
      expect(service.findByStore).toHaveBeenCalledWith(3, storeQuery);
    });

    it('should forward plain query filter aliases into PaginateQuery.filter without overriding explicit filter params', async () => {
      const paginated = {
        data: [],
        meta: { itemsPerPage: 20, totalItems: 0, currentPage: 1, totalPages: 0 },
        links: { current: 'http://localhost/products' },
      };
      (service.findAll as jest.Mock).mockResolvedValue(paginated);
      (service.findByStore as jest.Mock).mockResolvedValue(paginated);

      await controller.findAll(
        { path: 'products', filter: { categoryId: '$eq:9' } },
        '1',
        '5',
        'true',
        'true',
      );
      expect(service.findAll).toHaveBeenCalledWith({
        path: 'products',
        filter: {
          categoryId: '$eq:9',
          storeId: '1',
          isAvailable: 'true',
          inStock: 'true',
        },
      });

      await controller.findByStore(
        3,
        { path: 'stores/3/products' },
        '5',
        undefined,
        'false',
      );
      expect(service.findByStore).toHaveBeenCalledWith(3, {
        path: 'stores/3/products',
        filter: {
          categoryId: '5',
          inStock: 'false',
        },
      });
    });
  });

  describe('Protected Endpoints - Guards & Roles', () => {
    it('8. should protect create, update and remove with JwtAuthGuard, RolesGuard and MERCHANT/ADMIN roles', () => {
      for (const handler of [
        controller.create,
        controller.update,
        controller.remove,
      ]) {
        const guards = Reflect.getMetadata('__guards__', handler);
        expect(guards).toContain(JwtAuthGuard);
        expect(guards).toContain(RolesGuard);

        const roles = Reflect.getMetadata(ROLES_KEY, handler);
        expect(roles).toEqual([UserRole.MERCHANT, UserRole.ADMIN]);
      }
    });

    it('should reject public/customer users and allow merchant/admin via RolesGuard', () => {
      const rolesGuard = new RolesGuard(reflector);
      const makeContext = (
        handler: (...args: any[]) => unknown,
        user?: Partial<User>,
      ): ExecutionContext =>
        ({
          getHandler: () => handler,
          getClass: () => ProductsController,
          switchToHttp: () => ({
            getRequest: () => ({ user }),
          }),
        }) as unknown as ExecutionContext;

      expect(() =>
        rolesGuard.canActivate(makeContext(controller.create, undefined)),
      ).toThrow(ForbiddenException);

      expect(() =>
        rolesGuard.canActivate(
          makeContext(controller.create, { id: 30, role: UserRole.USER }),
        ),
      ).toThrow(ForbiddenException);

      expect(
        rolesGuard.canActivate(
          makeContext(controller.create, { id: 10, role: UserRole.MERCHANT }),
        ),
      ).toBe(true);

      expect(
        rolesGuard.canActivate(
          makeContext(controller.create, { id: 99, role: UserRole.ADMIN }),
        ),
      ).toBe(true);
    });
  });

  describe('Protected Endpoints - Delegation', () => {
    it('should delegate create, update and remove to ProductsService', async () => {
      const createDto = { name: 'Laptop', price: '1200.00', stock: 5 };
      (service.create as jest.Mock).mockResolvedValue({ id: 1, ...createDto });
      const created = await controller.create(2, { user: mockMerchant }, createDto);
      expect(service.create).toHaveBeenCalledWith(2, mockMerchant, createDto);
      expect(created).toHaveProperty('id', 1);

      const updateDto = { stock: 3 };
      (service.update as jest.Mock).mockResolvedValue({ id: 1, stock: 3 });
      const updated = await controller.update(
        2,
        1,
        { user: mockMerchant },
        updateDto,
      );
      expect(service.update).toHaveBeenCalledWith(2, 1, mockMerchant, updateDto);
      expect(updated).toHaveProperty('stock', 3);

      (service.remove as jest.Mock).mockResolvedValue({
        message: 'Product 1 deleted successfully',
      });
      const removed = await controller.remove(2, 1, { user: mockMerchant });
      expect(service.remove).toHaveBeenCalledWith(2, 1, mockMerchant);
      expect(removed.message).toContain('1');
    });
  });
});
