import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { validateSync } from 'class-validator';
import { paginate } from 'nestjs-paginate';
import { PRODUCT_PAGINATION_CONFIG, ProductsService } from './products.service';
import { Product } from './entities/product.entity';
import { Store } from 'src/stores/entities/store.entity';
import { Category } from 'src/categories/entities/category.entity';
import { Upload } from 'src/uploads/entities/upload.entity';
import { User, UserRole } from 'src/users/entities/users.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

jest.mock('nestjs-paginate', () => ({
  ...jest.requireActual('nestjs-paginate'),
  paginate: jest.fn(),
}));

function createMockQueryBuilder(results: Product[] = [], total = 0, single: Product | null = null) {
  const qb: Record<string, jest.Mock> = {
    innerJoin: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getManyAndCount: jest.fn().mockResolvedValue([results, total]),
    getOne: jest.fn().mockResolvedValue(single),
  };
  return qb;
}

describe('ProductsService', () => {
  let service: ProductsService;
  let productRepo: jest.Mocked<Partial<Repository<Product>>>;
  let storeRepo: jest.Mocked<Partial<Repository<Store>>>;
  let categoryRepo: jest.Mocked<Partial<Repository<Category>>>;
  let uploadRepo: jest.Mocked<Partial<Repository<Upload>>>;

  const merchantOwner: User = {
    id: 10,
    role: UserRole.MERCHANT,
    email: 'owner@example.com',
  } as User;

  const otherMerchant: User = {
    id: 20,
    role: UserRole.MERCHANT,
    email: 'other@example.com',
  } as User;

  const customerUser: User = {
    id: 30,
    role: UserRole.USER,
    email: 'customer@example.com',
  } as User;

  const adminUser: User = {
    id: 99,
    role: UserRole.ADMIN,
    email: 'admin@example.com',
  } as User;

  const ownerStore: Store = {
    id: 1,
    merchant_id: 10,
    name: 'Tech Haven',
    slug: 'tech-haven',
    is_active: true,
  } as Store;

  const inactiveStore: Store = {
    id: 2,
    merchant_id: 10,
    name: 'Closed Store',
    slug: 'closed-store',
    is_active: false,
  } as Store;

  const mockCategory: Category = {
    id: 5,
    name: 'Electronics',
  } as Category;

  const existingProduct: Product = {
    id: 100,
    store_id: 1,
    category_id: 5,
    name: 'Wireless Mouse',
    description: 'Ergonomic mouse',
    price: '29.99',
    stock: 15,
    isAvailable: true,
    created_at: new Date(),
    updated_at: new Date(),
  } as Product;

  beforeEach(async () => {
    productRepo = {
      create: jest.fn((data) => data as Product),
      save: jest.fn(async (entity) => ({ id: 100, ...entity }) as Product),
      findOne: jest.fn(),
      delete: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    storeRepo = {
      findOne: jest.fn(),
    };

    categoryRepo = {
      findOne: jest.fn(),
    };

    uploadRepo = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: getRepositoryToken(Product), useValue: productRepo },
        { provide: getRepositoryToken(Store), useValue: storeRepo },
        { provide: getRepositoryToken(Category), useValue: categoryRepo },
        { provide: getRepositoryToken(Upload), useValue: uploadRepo },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);

    (paginate as jest.Mock).mockReset();
    (paginate as jest.Mock).mockImplementation(async (query, qb, config) => {
      const [data, total] = await qb.getManyAndCount();
      const limit = query?.limit || config?.defaultLimit || 20;
      const page = query?.page || 1;
      const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
      return {
        data,
        meta: {
          itemsPerPage: limit,
          totalItems: total,
          currentPage: page,
          totalPages,
        },
        links: {
          current: `http://localhost/products?page=${page}&limit=${limit}`,
        },
      };
    });
  });

  describe('CreateProductDto validation', () => {
    it('should fail validation when name exceeds 150 characters or price is invalid', () => {
      const dto = Object.assign(new CreateProductDto(), {
        name: 'a'.repeat(151),
        price: '-10.999',
        stock: -1,
      });

      const errors = validateSync(dto);
      const props = errors.map((e) => e.property);
      expect(props).toContain('name');
      expect(props).toContain('price');
      expect(props).toContain('stock');
    });

    it('should pass validation with valid product data', () => {
      const dto = Object.assign(new CreateProductDto(), {
        name: 'USB-C Cable',
        price: '12.50',
        stock: 0,
        categoryId: 5,
        isAvailable: true,
      });

      const errors = validateSync(dto);
      expect(errors).toHaveLength(0);
    });

    it('should reject non-finite, non-string/number, and overflowing prices in CreateProductDto and validate partial UpdateProductDto', () => {
      for (const invalidPrice of [
        Infinity,
        NaN,
        {} as unknown as string,
        '100000000.00',
      ]) {
        const dto = Object.assign(new CreateProductDto(), {
          name: 'Valid Name',
          price: invalidPrice,
        });
        expect(validateSync(dto).map((e) => e.property)).toContain('price');
      }

      const validPartial = Object.assign(new UpdateProductDto(), {
        price: '99999999.99',
      });
      expect(validateSync(validPartial)).toHaveLength(0);

      const invalidPartial = Object.assign(new UpdateProductDto(), {
        price: '-1.00',
      });
      expect(validateSync(invalidPartial).map((e) => e.property)).toContain(
        'price',
      );
    });
  });

  describe('create', () => {
    it('1. should allow a merchant to create a product in their own store', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (categoryRepo.findOne as jest.Mock).mockResolvedValue(mockCategory);

      const result = await service.create(1, merchantOwner, {
        name: 'Mechanical Keyboard',
        description: 'Tactile switches',
        price: 89.5,
        stock: 10,
        categoryId: 5,
      });

      expect(productRepo.create).toHaveBeenCalledWith({
        store_id: 1,
        category_id: 5,
        image_id: undefined,
        name: 'Mechanical Keyboard',
        description: 'Tactile switches',
        price: '89.50',
        stock: 10,
        isAvailable: true,
      });
      expect(productRepo.save).toHaveBeenCalled();
      expect(result.price).toBe('89.50');
      expect(result.isAvailable).toBe(true);
    });

    it('should default stock to 0 and isAvailable to true, ignoring protected/client fields', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);

      await service.create(1, merchantOwner, {
        name: 'Stand',
        price: '15',
        // Simulate malicious extra fields from request body
        id: 9999,
        storeId: 999,
        store_id: 999,
        image_id: 42,
        created_at: new Date('2020-01-01'),
      } as unknown as CreateProductDto);

      expect(productRepo.create).toHaveBeenCalledWith({
        store_id: 1,
        category_id: undefined,
        image_id: undefined,
        name: 'Stand',
        description: undefined,
        price: '15.00',
        stock: 0,
        isAvailable: true,
      });
    });

    it('2. should prevent a merchant from creating a product in another merchant store', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);

      await expect(
        service.create(1, otherMerchant, {
          name: 'Unauthorized Product',
          price: '10.00',
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(productRepo.save).not.toHaveBeenCalled();
    });

    it('should reject non-merchant customer role, unauthenticated user, and invalid storeId at service level', async () => {
      await expect(
        service.create(1, customerUser, {
          name: 'Customer Product',
          price: '10.00',
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.create(1, undefined as unknown as User, {
          name: 'Unauthenticated Product',
          price: '10.00',
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.create(0, merchantOwner, {
          name: 'Invalid Store Product',
          price: '10.00',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.update(1, 100, customerUser, { name: 'Customer Edit' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should reject name > 150 chars, non-string description, and non-boolean isAvailable on create', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);

      await expect(
        service.create(1, merchantOwner, {
          name: 'a'.repeat(151),
          price: '10.00',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Valid Name',
          price: '10.00',
          description: 123 as unknown as string,
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Valid Name',
          price: '10.00',
          isAvailable: 'false' as unknown as boolean,
        }),
      ).rejects.toThrow(BadRequestException);

      const unavailable = await service.create(1, merchantOwner, {
        name: 'Draft Product',
        price: '10.00',
        isAvailable: false,
      });
      expect(unavailable.isAvailable).toBe(false);
    });

    it('should throw NotFoundException if store does not exist', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(null);

      await expect(
        service.create(999, merchantOwner, {
          name: 'Product',
          price: '10.00',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('6a. should allow ADMIN to create a product in any existing store', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);

      const result = await service.create(1, adminUser, {
        name: 'Admin Added Item',
        price: '45.00',
      });

      expect(result.store_id).toBe(1);
      expect(result.name).toBe('Admin Added Item');
    });

    it('9. should reject invalid or non-existent category', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (categoryRepo.findOne as jest.Mock).mockResolvedValue(null);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Item',
          price: '10.00',
          categoryId: 999,
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Item',
          price: '10.00',
          categoryId: 0,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('10. should reject invalid prices and negative stock', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);

      const invalidPrices = ['-5.00', '10.999', 'abc', '', '100000000.00', NaN];
      for (const price of invalidPrices) {
        await expect(
          service.create(1, merchantOwner, {
            name: 'Item',
            price: price as string | number,
          }),
        ).rejects.toThrow(BadRequestException);
      }

      const invalidStocks = [-1, 1.5, '5' as unknown as number];
      for (const stock of invalidStocks) {
        await expect(
          service.create(1, merchantOwner, {
            name: 'Item',
            price: '10.00',
            stock,
          }),
        ).rejects.toThrow(BadRequestException);
      }
    });
  });

  describe('update', () => {
    it('3. should allow a merchant to update their own product and keep isAvailable independent of stock=0', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({ ...existingProduct });

      const result = await service.update(1, 100, merchantOwner, {
        name: 'Wireless Mouse Pro',
        price: '34.9',
        stock: 0,
      });

      expect(result.name).toBe('Wireless Mouse Pro');
      expect(result.price).toBe('34.90');
      expect(result.stock).toBe(0);
      expect(result.isAvailable).toBe(true);
    });

    it('4. should prevent a merchant from updating another merchant product', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);

      await expect(
        service.update(1, 100, otherMerchant, { name: 'Hacked' }),
      ).rejects.toThrow(ForbiddenException);

      expect(productRepo.save).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException if product belongs to a different store', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        store_id: 99,
      });

      await expect(
        service.update(1, 100, merchantOwner, { name: 'Cross-store edit' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('6b. should allow ADMIN to update any product', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({ ...existingProduct });

      const result = await service.update(1, 100, adminUser, {
        isAvailable: false,
      });

      expect(result.isAvailable).toBe(false);
    });

    it('should allow clearing categoryId with null and reject invalid category on update', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({ ...existingProduct });

      const cleared = await service.update(1, 100, merchantOwner, {
        categoryId: null,
      });
      expect(cleared.category_id).toBeNull();

      (categoryRepo.findOne as jest.Mock).mockResolvedValue(null);
      await expect(
        service.update(1, 100, merchantOwner, { categoryId: 999 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should preserve omitted fields and clear description when explicitly set to null', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: 77,
      });

      const partialResult = await service.update(1, 100, merchantOwner, {
        stock: 25,
      });
      expect(partialResult.name).toBe('Wireless Mouse');
      expect(partialResult.description).toBe('Ergonomic mouse');
      expect(partialResult.price).toBe('29.99');
      expect(partialResult.category_id).toBe(5);
      expect(partialResult.store_id).toBe(1);
      expect(partialResult.image_id).toBe(77);
      expect(partialResult.isAvailable).toBe(true);
      expect(partialResult.stock).toBe(25);

      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
      });
      const clearedDesc = await service.update(1, 100, merchantOwner, {
        description: null as unknown as string,
      });
      expect(clearedDesc.description).toBeNull();
    });

    it('should ignore malicious storeId, store_id, image_id and id fields during update', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: 55,
      });

      const result = await service.update(1, 100, merchantOwner, {
        name: 'Safe Name',
        id: 9999,
        storeId: 888,
        store_id: 888,
        image_id: 999,
      } as unknown as CreateProductDto);

      expect(result.id).toBe(100);
      expect(result.store_id).toBe(1);
      expect(result.image_id).toBe(55);
    });

    it('should reject invalid price, negative stock, and invalid required fields during update', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
      });

      await expect(
        service.update(1, 100, merchantOwner, { price: '-1.00' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, { price: '12.345' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, { stock: -5 }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, { name: '   ' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, {
          name: null as unknown as string,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, {
          price: null as unknown as string,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, {
          stock: null as unknown as number,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, {
          isAvailable: 'true' as unknown as boolean,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, {
          description: 12345 as unknown as string,
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 0, merchantOwner, { name: 'Invalid ID' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.remove(1, 0, merchantOwner),
      ).rejects.toThrow(BadRequestException);

      (categoryRepo.findOne as jest.Mock).mockResolvedValue({
        id: 8,
        name: 'Accessories',
      } as Category);
      const updatedFields = await service.update(1, 100, merchantOwner, {
        description: 'Updated description',
        categoryId: 8,
      });
      expect(updatedFields.description).toBe('Updated description');
      expect(updatedFields.category_id).toBe(8);
    });
  });

  describe('remove', () => {
    it('5. should prevent a merchant from deleting another merchant product', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);

      await expect(
        service.remove(1, 100, otherMerchant),
      ).rejects.toThrow(ForbiddenException);

      expect(productRepo.delete).not.toHaveBeenCalled();
    });

    it('should reject deleting a product from another store, a nonexistent product, or by a USER role', async () => {
      await expect(service.remove(1, 100, customerUser)).rejects.toThrow(
        ForbiddenException,
      );

      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        store_id: 99,
      });
      await expect(service.remove(1, 100, merchantOwner)).rejects.toThrow(
        NotFoundException,
      );

      (productRepo.findOne as jest.Mock).mockResolvedValue(null);
      await expect(service.remove(1, 999, merchantOwner)).rejects.toThrow(
        NotFoundException,
      );
      expect(productRepo.delete).not.toHaveBeenCalled();
    });

    it('should allow owning merchant and ADMIN to delete a product', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({ ...existingProduct });

      const merchantRes = await service.remove(1, 100, merchantOwner);
      expect(merchantRes.message).toContain('100');
      expect(productRepo.delete).toHaveBeenCalledWith(100);

      const adminRes = await service.remove(1, 100, adminUser);
      expect(adminRes.message).toContain('100');
    });
  });

  describe('public browsing, combined filters and pagination', () => {
    it('7. should return publicly available product by ID, exclude soft-deleted stores, and reject invalid/missing IDs', async () => {
      const qb = createMockQueryBuilder([], 0, existingProduct);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      const found = await service.findOne(100);
      expect(found).toEqual(existingProduct);
      expect(qb.where).toHaveBeenCalledWith('store.is_active = :storeIsActive', {
        storeIsActive: true,
      });
      expect(qb.andWhere).toHaveBeenCalledWith('store.deleted_at IS NULL');
      expect(qb.andWhere).toHaveBeenCalledWith(
        'product.isAvailable = :publicAvailable',
        { publicAvailable: true },
      );
      expect(qb.andWhere).toHaveBeenCalledWith('product.id = :id', { id: 100 });

      await expect(service.findOne(0)).rejects.toThrow(BadRequestException);
      await expect(service.findOne(-5)).rejects.toThrow(BadRequestException);

      const emptyQb = createMockQueryBuilder([], 0, null);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(emptyQb);
      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });

    it('should return active store products via findByStore, reject nonexistent store, and hide inactive store products', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(null);
      await expect(service.findByStore(999)).rejects.toThrow(NotFoundException);

      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      const activeQb = createMockQueryBuilder([existingProduct], 1);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(activeQb);

      const activeResult = await service.findByStore(1, { path: 'stores/1/products', categoryId: 5 } as any);
      expect(activeResult.data).toEqual([existingProduct]);
      expect(activeResult.meta.totalItems).toBe(1);
      expect(activeQb.andWhere).toHaveBeenCalledWith(
        'product.store_id = :storeId',
        { storeId: 1 },
      );
      expect(activeQb.andWhere).toHaveBeenCalledWith('store.deleted_at IS NULL');
      expect(paginate).toHaveBeenCalledWith(
        expect.objectContaining({
          filter: expect.objectContaining({ category_id: '$eq:5' }),
        }),
        activeQb,
        PRODUCT_PAGINATION_CONFIG,
      );

      (storeRepo.findOne as jest.Mock).mockResolvedValue(inactiveStore);
      const qb = createMockQueryBuilder([], 0);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      const result = await service.findByStore(2, { storeId: 1 } as any);
      expect(result.data).toEqual([]);
      expect(qb.andWhere).toHaveBeenCalledWith('product.store_id = :storeId', {
        storeId: 2,
      });
      expect(qb.where).toHaveBeenCalledWith('store.is_active = :storeIsActive', {
        storeIsActive: true,
      });
    });

    it('11. should allow combining storeId, categoryId, search, isAvailable and inStock filters', async () => {
      const qb = createMockQueryBuilder([existingProduct], 1);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      const result = await service.findAll({
        storeId: '1',
        categoryId: '5',
        search: '  Mouse_50% ',
        isAvailable: 'true',
        inStock: 'true',
      } as any);

      expect(result.data).toEqual([existingProduct]);
      expect(qb.andWhere).toHaveBeenCalledWith('store.deleted_at IS NULL');
      expect(qb.andWhere).toHaveBeenCalledWith(
        'product.isAvailable = :publicAvailable',
        { publicAvailable: true },
      );
      expect(qb.andWhere).toHaveBeenCalledWith('product.stock > 0');
      expect(paginate).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'Mouse_50%',
          filter: expect.objectContaining({
            store_id: '$eq:1',
            category_id: '$eq:5',
          }),
        }),
        qb,
        PRODUCT_PAGINATION_CONFIG,
      );
    });

    it('should support inStock=false and reject invalid storeId in findByStore', async () => {
      const qb = createMockQueryBuilder([], 0);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      await service.findAll({ inStock: 'false' } as any);
      expect(qb.andWhere).toHaveBeenCalledWith('product.stock = 0');

      await expect(service.findByStore(0)).rejects.toThrow(BadRequestException);
      await expect(service.findByStore(-1)).rejects.toThrow(BadRequestException);
    });

    it('should reject invalid storeId and categoryId query filters with BadRequestException', async () => {
      const qb = createMockQueryBuilder([existingProduct], 1);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      const invalidValues = ['abc', '0', '-2', '1.5', '', '$eq:0', '$in:1,abc'];
      for (const badVal of invalidValues) {
        await expect(
          service.findAll({ path: 'products', filter: { storeId: badVal } }),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.findAll({ path: 'products', filter: { store_id: badVal } }),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.findAll({ path: 'products', filter: { categoryId: badVal } }),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.findAll({ path: 'products', filter: { category_id: badVal } }),
        ).rejects.toThrow(BadRequestException);
      }

      // Valid $in operator should be accepted
      await service.findAll({
        path: 'products',
        filter: { category_id: '$in:1,5' },
      });
      expect(paginate).toHaveBeenCalledWith(
        expect.objectContaining({
          filter: { category_id: '$in:1,5' },
        }),
        qb,
        PRODUCT_PAGINATION_CONFIG,
      );
    });

    it('should not expose unavailable products when isAvailable=false is queried publicly', async () => {
      const qb = createMockQueryBuilder([], 0);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      await service.findAll({ isAvailable: false } as any);

      expect(qb.andWhere).toHaveBeenCalledWith(
        'product.isAvailable = :publicAvailable',
        { publicAvailable: true },
      );
      expect(qb.andWhere).toHaveBeenCalledWith(
        'product.isAvailable = :filterAvailable',
        { filterAvailable: false },
      );
    });

    it('should map filter.storeId, filter.categoryId, filter.inStock and filter.isAvailable aliases safely', async () => {
      const qb = createMockQueryBuilder([existingProduct], 1);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      await service.findAll({
        path: 'products',
        filter: {
          storeId: '$eq:1',
          categoryId: '$eq:5',
          inStock: '$eq:true',
          isAvailable: '$eq:true',
        },
      });

      expect(qb.andWhere).toHaveBeenCalledWith('product.stock > 0');
      expect(paginate).toHaveBeenCalledWith(
        expect.objectContaining({
          filter: {
            store_id: '$eq:1',
            category_id: '$eq:5',
          },
        }),
        qb,
        PRODUCT_PAGINATION_CONFIG,
      );

      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      const storeQb = createMockQueryBuilder([existingProduct], 1);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(storeQb);

      await service.findByStore(1, {
        path: 'stores/1/products',
        filter: {
          storeId: '$eq:999',
          store_id: '$eq:999',
          categoryId: '$eq:5',
          inStock: '$eq:false',
        },
      });

      expect(storeQb.andWhere).toHaveBeenCalledWith('product.stock = 0');
      expect(paginate).toHaveBeenCalledWith(
        expect.objectContaining({
          filter: {
            category_id: '$eq:5',
          },
        }),
        storeQb,
        PRODUCT_PAGINATION_CONFIG,
      );
    });

    it('12. should apply nestjs-paginate config with pagination defaults and custom page/limit', async () => {
      const qb = createMockQueryBuilder([existingProduct], 45);
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(qb);

      const defaultPage = await service.findAll({});
      expect(paginate).toHaveBeenCalledWith(
        expect.anything(),
        qb,
        PRODUCT_PAGINATION_CONFIG,
      );
      expect(PRODUCT_PAGINATION_CONFIG.defaultLimit).toBe(20);
      expect(PRODUCT_PAGINATION_CONFIG.maxLimit).toBe(100);
      expect(defaultPage.meta).toEqual({
        totalItems: 45,
        itemsPerPage: 20,
        totalPages: 3,
        currentPage: 1,
      });

      const customPage = await service.findAll({ page: 3, limit: 10 } as any);
      expect(paginate).toHaveBeenCalledWith(
        expect.objectContaining({ page: 3, limit: 10 }),
        qb,
        PRODUCT_PAGINATION_CONFIG,
      );
      expect(customPage.meta).toEqual({
        totalItems: 45,
        itemsPerPage: 10,
        totalPages: 5,
        currentPage: 3,
      });
    });
  });

  describe('error handling', () => {
    it('should not expose raw database error messages on repository or query failures', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.save as jest.Mock).mockRejectedValue(
        new Error('ER_BAD_FIELD_ERROR: Unknown column foo in field list'),
      );

      let createError: unknown;
      try {
        await service.create(1, merchantOwner, { name: 'Item', price: '10.00' });
      } catch (err) {
        createError = err;
      }
      expect(createError).toBeInstanceOf(InternalServerErrorException);
      expect((createError as Error).message).not.toContain('ER_BAD_FIELD_ERROR');

      (productRepo.findOne as jest.Mock).mockResolvedValue({ ...existingProduct });
      (productRepo.delete as jest.Mock).mockRejectedValue(
        new Error('ER_ROW_IS_REFERENCED_2: raw constraint'),
      );
      let deleteError: unknown;
      try {
        await service.remove(1, 100, merchantOwner);
      } catch (err) {
        deleteError = err;
      }
      expect(deleteError).toBeInstanceOf(InternalServerErrorException);
      expect((deleteError as Error).message).not.toContain('ER_ROW_IS_REFERENCED_2');

      const failingQb = createMockQueryBuilder();
      failingQb.getOne.mockRejectedValue(new Error('SQL syntax near raw_table'));
      failingQb.getManyAndCount.mockRejectedValue(
        new Error('SQL syntax near raw_table'),
      );
      (productRepo.createQueryBuilder as jest.Mock).mockReturnValue(failingQb);

      let findOneError: unknown;
      try {
        await service.findOne(1);
      } catch (err) {
        findOneError = err;
      }
      expect(findOneError).toBeInstanceOf(InternalServerErrorException);
      expect((findOneError as Error).message).not.toContain('raw_table');

      let findAllError: unknown;
      try {
        await service.findAll({});
      } catch (err) {
        findAllError = err;
      }
      expect(findAllError).toBeInstanceOf(InternalServerErrorException);
      expect((findAllError as Error).message).not.toContain('raw_table');
    });
  });

  describe('Product Image Assignment & Upload Ownership (Phase 3)', () => {
    const ownedImageUpload: Upload = {
      id: 50,
      url: 'http://localhost:3300/public/uploads/general/general-abc.jpg',
      public_id: '/public/uploads/general/general-abc.jpg',
      asset_id: 'abc',
      type: 'general',
      resource_type: 'image',
      uploaded_by_user_id: 10, // merchantOwner.id
    } as Upload;

    const otherUserImageUpload: Upload = {
      id: 60,
      url: 'http://localhost:3300/public/uploads/general/general-def.png',
      public_id: '/public/uploads/general/general-def.png',
      asset_id: 'def',
      type: 'general',
      resource_type: 'image',
      uploaded_by_user_id: 20, // otherMerchant.id
    } as Upload;

    const videoUpload: Upload = {
      id: 70,
      url: 'http://localhost:3300/public/uploads/media-videos/clip.mp4',
      public_id: '/public/uploads/media-videos/clip.mp4',
      asset_id: 'vid',
      type: 'media-videos',
      resource_type: 'video',
      uploaded_by_user_id: 10,
    } as Upload;

    const legacyNullUpload: Upload = {
      id: 80,
      url: 'http://localhost:3300/public/uploads/general/legacy.jpg',
      public_id: '/public/uploads/general/legacy.jpg',
      asset_id: 'legacy',
      type: 'general',
      resource_type: 'image',
      uploaded_by_user_id: undefined,
    } as Upload;

    it('should validate imageId in CreateProductDto', () => {
      const invalidDto = Object.assign(new CreateProductDto(), {
        name: 'Phone Case',
        price: '10.00',
        imageId: 0,
      });
      expect(validateSync(invalidDto).map((e) => e.property)).toContain(
        'imageId',
      );

      const validDto = Object.assign(new CreateProductDto(), {
        name: 'Phone Case',
        price: '10.00',
        imageId: 50,
      });
      expect(validateSync(validDto)).toHaveLength(0);
    });

    it('should create a product with a valid owned image', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(ownedImageUpload);

      const result = await service.create(1, merchantOwner, {
        name: 'Camera Lens',
        price: '299.99',
        imageId: 50,
      });

      expect(uploadRepo.findOne).toHaveBeenCalledWith({ where: { id: 50 } });
      expect(result.image_id).toBe(50);
    });

    it('should reject creating a product with a nonexistent image ID', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(null);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Camera Lens',
          price: '299.99',
          imageId: 9999,
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Camera Lens',
          price: '299.99',
          imageId: 0,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(productRepo.save).not.toHaveBeenCalled();
    });

    it('should reject creating a product with a non-image upload', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(videoUpload);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Camera Lens',
          price: '299.99',
          imageId: 70,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(productRepo.save).not.toHaveBeenCalled();
    });

    it('should prevent a merchant from attaching another user image', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(otherUserImageUpload);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Camera Lens',
          price: '299.99',
          imageId: 60,
        }),
      ).rejects.toThrow(ForbiddenException);

      expect(productRepo.save).not.toHaveBeenCalled();
    });

    it('should prevent a merchant from assigning a legacy upload with NULL ownership', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(legacyNullUpload);

      await expect(
        service.create(1, merchantOwner, {
          name: 'Camera Lens',
          price: '299.99',
          imageId: 80,
        }),
      ).rejects.toThrow(ForbiddenException);

      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: undefined,
      });

      await expect(
        service.update(1, 100, merchantOwner, { imageId: 80 }),
      ).rejects.toThrow(ForbiddenException);

      expect(productRepo.save).not.toHaveBeenCalled();
    });

    it('should allow an administrator to assign any existing image upload (including legacy NULL uploads) while rejecting non-images', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(otherUserImageUpload);

      const created = await service.create(1, adminUser, {
        name: 'Admin Product',
        price: '50.00',
        imageId: 60,
      });
      expect(created.image_id).toBe(60);

      (uploadRepo.findOne as jest.Mock).mockResolvedValue(legacyNullUpload);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: undefined,
      });
      const updated = await service.update(1, 100, adminUser, { imageId: 80 });
      expect(updated.image_id).toBe(80);

      (uploadRepo.findOne as jest.Mock).mockResolvedValue(videoUpload);
      await expect(
        service.create(1, adminUser, {
          name: 'Invalid Admin Media',
          price: '50.00',
          imageId: 70,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should update a product with a valid new owned image', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: undefined,
      });
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(ownedImageUpload);

      const updated = await service.update(1, 100, merchantOwner, {
        imageId: 50,
      });

      expect(uploadRepo.findOne).toHaveBeenCalledWith({ where: { id: 50 } });
      expect(updated.image_id).toBe(50);
    });

    it('should clear product image when updating with imageId: null', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: 50,
        image: ownedImageUpload,
      });

      const updated = await service.update(1, 100, merchantOwner, {
        imageId: null,
      });

      expect(updated.image_id).toBeNull();
      expect(updated.image).toBeUndefined();
      expect(uploadRepo.findOne).not.toHaveBeenCalled();
    });

    it('should preserve current image when updating a product without imageId', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: 50,
      });

      const updated = await service.update(1, 100, merchantOwner, {
        name: 'Updated Name Only',
      });

      expect(updated.image_id).toBe(50);
      expect(uploadRepo.findOne).not.toHaveBeenCalled();
    });

    it('should short-circuit without re-validating upload when updating with the same imageId and reject invalid imageId', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore);
      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        image_id: 50,
      });

      const updated = await service.update(1, 100, merchantOwner, {
        imageId: 50,
      });

      expect(updated.image_id).toBe(50);
      expect(uploadRepo.findOne).not.toHaveBeenCalled();

      await expect(
        service.update(1, 100, merchantOwner, { imageId: 0 }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.update(1, 100, merchantOwner, {
          imageId: '50' as unknown as number,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should still enforce store and product ownership even when a valid owned imageId is supplied', async () => {
      (storeRepo.findOne as jest.Mock).mockResolvedValue(ownerStore); // belongs to merchantOwner (id: 10)
      (uploadRepo.findOne as jest.Mock).mockResolvedValue(otherUserImageUpload); // belongs to otherMerchant (id: 20)

      await expect(
        service.create(1, otherMerchant, {
          name: 'Cross-Store Product',
          price: '20.00',
          imageId: 60,
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(1, 100, otherMerchant, {
          imageId: 60,
        }),
      ).rejects.toThrow(ForbiddenException);

      (productRepo.findOne as jest.Mock).mockResolvedValue({
        ...existingProduct,
        store_id: 99,
      });
      await expect(
        service.update(1, 100, merchantOwner, {
          imageId: 50,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(productRepo.save).not.toHaveBeenCalled();
    });
  });
});
