// Set test database BEFORE importing modules
import 'dotenv/config';
if (process.env.DB_NAME && process.env.DB_NAME !== 'rf_test_way') {
  throw new Error(
    `Refusing to run E2E tests against unexpected database "${process.env.DB_NAME}". Expected "rf_test_way".`,
  );
}
process.env.DB_NAME = 'rf_test_way';
process.env.DB_SYNCHRONIZE = 'false';

// Mock ESM uuid for Jest CommonJS test runner with unique values per upload
let e2eUuidCounter = 0;
jest.mock('uuid', () => ({
  v4: () => `mocked-products-e2e-uuid-${++e2eUuidCounter}`,
}));

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource, In, Repository } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AppModule } from '../src/app.module';
import { User, UserRole } from '../src/users/entities/users.entity';
import { Store } from '../src/stores/entities/store.entity';
import { Category } from '../src/categories/entities/category.entity';
import { Upload } from '../src/uploads/entities/upload.entity';
import { Product } from '../src/products/entities/product.entity';
import { LocalStorageEngine } from '../src/uploads/local-storage.engine';

// Minimal valid 1x1 PNG buffer for real upload integration tests
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK3cAAAAASUVORK5CYII=',
  'base64',
);

describe('Products & Inventory End-to-End Workflow', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let userRepo: Repository<User>;
  let storeRepo: Repository<Store>;
  let categoryRepo: Repository<Category>;
  let uploadRepo: Repository<Upload>;
  let productRepo: Repository<Product>;

  const runId = Date.now();
  const password = 'Password123!@#';
  const merchantAEmail = `merchant.a.products.${runId}@example.com`;
  const merchantBEmail = `merchant.b.products.${runId}@example.com`;
  const customerEmail = `customer.products.${runId}@example.com`;

  let merchantAToken: string;
  let merchantBToken: string;
  let customerToken: string;

  let storeAId: number;
  let storeBId: number;
  let inactiveStoreId: number;
  let softDeletedStoreId: number;

  let categoryElectronics: Category;
  let categoryAccessories: Category;

  let uploadA1: Upload;
  let uploadA2: Upload;
  let uploadB1: Upload;

  let createdProductId: number;
  let outOfStockProductId: number;
  let unavailableProductId: number;
  let inactiveStoreProductId: number;
  let deletedStoreProductId: number;

  const createdUserIds: number[] = [];
  const createdStoreIds: number[] = [];
  const createdCategoryIds: number[] = [];
  const createdUploadRecords: { id: number; public_id: string }[] = [];
  const createdProductIds: number[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();

    dataSource = moduleFixture.get<DataSource>(DataSource);
    const activeDb = (dataSource.options as { database?: string }).database;
    if (activeDb !== 'rf_test_way') {
      throw new Error(
        `Unsafe database target "${activeDb}". Aborting E2E suite (expected "rf_test_way").`,
      );
    }

    userRepo = moduleFixture.get<Repository<User>>(getRepositoryToken(User));
    storeRepo = moduleFixture.get<Repository<Store>>(getRepositoryToken(Store));
    categoryRepo = moduleFixture.get<Repository<Category>>(
      getRepositoryToken(Category),
    );
    uploadRepo = moduleFixture.get<Repository<Upload>>(
      getRepositoryToken(Upload),
    );
    productRepo = moduleFixture.get<Repository<Product>>(
      getRepositoryToken(Product),
    );

    categoryElectronics = await categoryRepo.save(
      categoryRepo.create({ name: `E2E Electronics ${runId}` }),
    );
    createdCategoryIds.push(categoryElectronics.id);

    categoryAccessories = await categoryRepo.save(
      categoryRepo.create({ name: `E2E Accessories ${runId}` }),
    );
    createdCategoryIds.push(categoryAccessories.id);
  }, 45000);

  afterAll(async () => {
    try {
      // 1. Delete products first (products.store_id has ON DELETE RESTRICT)
      if (createdProductIds.length > 0) {
        await productRepo.delete({ id: In(createdProductIds) });
      }
      if (createdStoreIds.length > 0) {
        await productRepo.delete({ store_id: In(createdStoreIds) });
        await storeRepo.delete({ id: In(createdStoreIds) });
      }
      // 2. Delete physical files and upload records
      for (const upload of createdUploadRecords) {
        await LocalStorageEngine.deleteFile(upload.public_id);
      }
      if (createdUploadRecords.length > 0) {
        await uploadRepo.delete({
          id: In(createdUploadRecords.map((u) => u.id)),
        });
      }
      // 3. Delete categories and users
      if (createdCategoryIds.length > 0) {
        await categoryRepo.delete({ id: In(createdCategoryIds) });
      }
      if (createdUserIds.length > 0) {
        await userRepo.delete({ id: In(createdUserIds) });
      }
    } catch (cleanupError) {
      console.warn('Error during Products E2E teardown cleanup:', cleanupError);
    } finally {
      if (app) {
        await app.close();
      }
    }
  }, 30000);

  it('1. should register and log in Merchant A, Merchant B, and Customer (USER)', async () => {
    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullname: 'Merchant A',
        email: merchantAEmail,
        password,
        role: UserRole.MERCHANT,
      })
      .expect(201);
    createdUserIds.push(regA.body.user.id);

    const loginA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: merchantAEmail, password })
      .expect(201);
    merchantAToken = loginA.body.token;
    expect(typeof merchantAToken).toBe('string');

    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullname: 'Merchant B',
        email: merchantBEmail,
        password,
        role: UserRole.MERCHANT,
      })
      .expect(201);
    createdUserIds.push(regB.body.user.id);

    const loginB = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: merchantBEmail, password })
      .expect(201);
    merchantBToken = loginB.body.token;
    expect(typeof merchantBToken).toBe('string');

    const regCustomer = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullname: 'Customer User',
        email: customerEmail,
        password,
        role: UserRole.USER,
      })
      .expect(201);
    createdUserIds.push(regCustomer.body.user.id);

    const loginCustomer = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: customerEmail, password })
      .expect(201);
    customerToken = loginCustomer.body.token;
    expect(typeof customerToken).toBe('string');
  });

  it('2. should create prerequisite stores and upload images via /api/v1/uploads', async () => {
    const createStore = async (token: string, name: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/stores')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name,
          contact_email: `store.${runId}@example.com`,
          primary_phone: '+2348011223344',
          address_line: '100 Way Ave',
          latitude: 6.5956,
          longitude: 3.3421,
          primary_category_id: categoryElectronics.id,
        })
        .expect(201);
      createdStoreIds.push(res.body.id);
      return res.body.id as number;
    };

    storeAId = await createStore(merchantAToken, `Store A ${runId}`);
    storeBId = await createStore(merchantBToken, `Store B ${runId}`);
    inactiveStoreId = await createStore(
      merchantAToken,
      `Inactive Store ${runId}`,
    );
    softDeletedStoreId = await createStore(
      merchantAToken,
      `Deleted Store ${runId}`,
    );

    const uploadResA1 = await request(app.getHttpServer())
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${merchantAToken}`)
      .field('type', 'general')
      .attach('file', TINY_PNG_BUFFER, 'product-a1.png')
      .expect(201);
    uploadA1 = uploadResA1.body[0];
    createdUploadRecords.push({
      id: uploadA1.id,
      public_id: uploadA1.public_id,
    });

    const uploadResA2 = await request(app.getHttpServer())
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${merchantAToken}`)
      .field('type', 'general')
      .attach('file', TINY_PNG_BUFFER, 'product-a2.png')
      .expect(201);
    uploadA2 = uploadResA2.body[0];
    createdUploadRecords.push({
      id: uploadA2.id,
      public_id: uploadA2.public_id,
    });

    const uploadResB1 = await request(app.getHttpServer())
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${merchantBToken}`)
      .field('type', 'general')
      .attach('file', TINY_PNG_BUFFER, 'product-b1.png')
      .expect(201);
    uploadB1 = uploadResB1.body[0];
    createdUploadRecords.push({
      id: uploadB1.id,
      public_id: uploadB1.public_id,
    });

    expect(uploadA1.id).toBeGreaterThan(0);
    expect(uploadA2.id).toBeGreaterThan(0);
    expect(uploadB1.id).toBeGreaterThan(0);
  });

  it('3. should reject unauthenticated and USER-role write requests', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .send({ name: 'Unauth Product', price: '10.00' })
      .expect(401);

    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeAId}/products/1`)
      .send({ name: 'Unauth Patch' })
      .expect(401);

    await request(app.getHttpServer())
      .delete(`/api/v1/stores/${storeAId}/products/1`)
      .expect(401);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ name: 'Customer Product', price: '10.00' })
      .expect(403);
  });

  it('4. should validate product name, price, stock, category, store and image references on create', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: '   ', price: '10.00' })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: 'Invalid Price', price: '-5.00' })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: 'Invalid Decimals', price: '10.999' })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: 'Negative Stock', price: '10.00', stock: -1 })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: 'Bad Category', price: '10.00', categoryId: 99999999 })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/99999999/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: 'Missing Store', price: '10.00' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: 'Missing Image', price: '10.00', imageId: 99999999 })
      .expect(400);

    // Merchant A cannot assign Merchant B's uploaded image
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: 'Stolen Image', price: '10.00', imageId: uploadB1.id })
      .expect(403);
  });

  it('5. should allow Merchant A to create products with owned image and prevent Merchant B from creating in Store A', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantBToken}`)
      .send({ name: 'Cross Merchant Item', price: '15.00' })
      .expect(403);

    const res = await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({
        name: `Wireless Keyboard ${runId}`,
        description: 'Compact mechanical keyboard',
        price: 79.5,
        stock: 12,
        categoryId: categoryElectronics.id,
        imageId: uploadA1.id,
      })
      .expect(201);

    createdProductId = res.body.id;
    createdProductIds.push(createdProductId);

    expect(res.body.store_id).toBe(storeAId);
    expect(res.body.category_id).toBe(categoryElectronics.id);
    expect(res.body.image_id).toBe(uploadA1.id);
    expect(res.body.price).toBe('79.50');
    expect(res.body.stock).toBe(12);
    expect(res.body.isAvailable).toBe(true);

    // Create an out-of-stock available product in Store A (Accessories)
    const outOfStockRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({
        name: `USB Hub ${runId}`,
        price: '19.99',
        stock: 0,
        categoryId: categoryAccessories.id,
      })
      .expect(201);
    outOfStockProductId = outOfStockRes.body.id;
    createdProductIds.push(outOfStockProductId);

    // Create an unavailable product in Store A
    const unavailableRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${storeAId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({
        name: `Hidden Draft ${runId}`,
        price: '49.00',
        stock: 5,
        isAvailable: false,
      })
      .expect(201);
    unavailableProductId = unavailableRes.body.id;
    createdProductIds.push(unavailableProductId);

    // Create products in stores that will be deactivated and soft-deleted
    const inactiveProdRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${inactiveStoreId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: `Inactive Store Item ${runId}`, price: '25.00', stock: 3 })
      .expect(201);
    inactiveStoreProductId = inactiveProdRes.body.id;
    createdProductIds.push(inactiveStoreProductId);

    const deletedProdRes = await request(app.getHttpServer())
      .post(`/api/v1/stores/${softDeletedStoreId}/products`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: `Deleted Store Item ${runId}`, price: '35.00', stock: 4 })
      .expect(201);
    deletedStoreProductId = deletedProdRes.body.id;
    createdProductIds.push(deletedStoreProductId);

    // Deactivate inactiveStoreId and soft-delete softDeletedStoreId
    await storeRepo.update(inactiveStoreId, { is_active: false });
    await request(app.getHttpServer())
      .delete(`/api/v1/stores/${softDeletedStoreId}`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .expect(200);
  });

  it('6. should list and retrieve public products, enforce filters & pagination, and hide unavailable/inactive/deleted store products', async () => {
    // Single product retrieval
    const singleRes = await request(app.getHttpServer())
      .get(`/api/v1/products/${createdProductId}`)
      .expect(200);
    expect(singleRes.body.id).toBe(createdProductId);
    expect(singleRes.body.price).toBe('79.50');
    expect(singleRes.body.image).toMatchObject({ id: uploadA1.id });

    // Unavailable product and inactive/deleted store products are hidden on single retrieval
    await request(app.getHttpServer())
      .get(`/api/v1/products/${unavailableProductId}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/products/${inactiveStoreProductId}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/products/${deletedStoreProductId}`)
      .expect(404);

    // Store-scoped listing
    const storeListRes = await request(app.getHttpServer())
      .get(`/api/v1/stores/${storeAId}/products`)
      .expect(200);
    expect(Array.isArray(storeListRes.body.data)).toBe(true);
    expect(storeListRes.body.meta).toBeDefined();
    expect(storeListRes.body.meta.itemsPerPage).toBe(20);
    const storeIdsReturned = storeListRes.body.data.map((p: Product) => p.id);
    expect(storeIdsReturned).toContain(createdProductId);
    expect(storeIdsReturned).toContain(outOfStockProductId);
    expect(storeIdsReturned).not.toContain(unavailableProductId);

    // Combined search, categoryId, storeId and inStock=true filter
    const filteredInStock = await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({
        storeId: String(storeAId),
        categoryId: String(categoryElectronics.id),
        search: `Keyboard ${runId}`,
        inStock: 'true',
      })
      .expect(200);
    expect(filteredInStock.body.data.map((p: Product) => p.id)).toEqual([
      createdProductId,
    ]);

    // inStock=false filter scoped to storeA
    const filteredOutOfStock = await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({
        storeId: String(storeAId),
        inStock: 'false',
      })
      .expect(200);
    expect(filteredOutOfStock.body.data.map((p: Product) => p.id)).toEqual([
      outOfStockProductId,
    ]);

    // Public listing excludes unavailable, inactive store, and soft-deleted store products
    const publicAll = await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({ limit: '50' })
      .expect(200);
    const allIds = publicAll.body.data.map((p: Product) => p.id);
    expect(allIds).not.toContain(unavailableProductId);
    expect(allIds).not.toContain(inactiveStoreProductId);
    expect(allIds).not.toContain(deletedStoreProductId);

    // Pagination page & limit (including maxLimit=100 clamp)
    const pageRes = await request(app.getHttpServer())
      .get(`/api/v1/stores/${storeAId}/products`)
      .query({ page: '1', limit: '1' })
      .expect(200);
    expect(pageRes.body.data).toHaveLength(1);
    expect(pageRes.body.meta.itemsPerPage).toBe(1);
    expect(pageRes.body.meta.currentPage).toBe(1);
    expect(pageRes.body.meta.totalItems).toBe(2);
    expect(pageRes.body.meta.totalPages).toBe(2);

    const maxClampRes = await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({ limit: '250' })
      .expect(200);
    expect(maxClampRes.body.meta.itemsPerPage).toBe(100);
  });

  it('7. should update owned products, preserve omitted fields, update/clear images, and block cross-merchant updates', async () => {
    // Merchant B cannot update Merchant A's product
    await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeAId}/products/${createdProductId}`)
      .set('Authorization', `Bearer ${merchantBToken}`)
      .send({ name: 'Hijacked Product' })
      .expect(403);

    // Partial update omitting imageId preserves uploadA1
    const partialRes = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeAId}/products/${createdProductId}`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ name: `Mechanical Keyboard Pro ${runId}`, stock: 0 })
      .expect(200);
    expect(partialRes.body.name).toBe(`Mechanical Keyboard Pro ${runId}`);
    expect(partialRes.body.price).toBe('79.50');
    expect(partialRes.body.stock).toBe(0);
    expect(partialRes.body.isAvailable).toBe(true);
    expect(partialRes.body.image_id).toBe(uploadA1.id);

    // Update image to uploadA2
    const reassignImageRes = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeAId}/products/${createdProductId}`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ imageId: uploadA2.id })
      .expect(200);
    expect(reassignImageRes.body.image_id).toBe(uploadA2.id);

    // Clear image with imageId: null
    const clearImageRes = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${storeAId}/products/${createdProductId}`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .send({ imageId: null })
      .expect(200);
    expect(clearImageRes.body.image_id).toBeNull();
  });

  it('8. should prevent cross-merchant deletion, allow owning merchant to delete, and hide deleted product publicly', async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/stores/${storeAId}/products/${createdProductId}`)
      .set('Authorization', `Bearer ${merchantBToken}`)
      .expect(403);

    const deleteRes = await request(app.getHttpServer())
      .delete(`/api/v1/stores/${storeAId}/products/${createdProductId}`)
      .set('Authorization', `Bearer ${merchantAToken}`)
      .expect(200);
    expect(deleteRes.body.message).toContain(String(createdProductId));

    await request(app.getHttpServer())
      .get(`/api/v1/products/${createdProductId}`)
      .expect(404);

    // Confirm uploaded asset was NOT cascade-deleted
    const uploadStillExists = await uploadRepo.findOne({
      where: { id: uploadA2.id },
    });
    expect(uploadStillExists).not.toBeNull();
  });
});
