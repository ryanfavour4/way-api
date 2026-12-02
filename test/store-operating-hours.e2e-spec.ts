// Set test database BEFORE importing modules
process.env.DB_NAME = 'rf_way_test';
process.env.DB_SYNCHRONIZE = 'false';

// Mock ESM uuid for Jest CommonJS test runner
jest.mock('uuid', () => ({
  v4: () => 'mocked-e2e-uuid',
}));

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { UserRole, User } from '../src/users/entities/users.entity';
import { Store } from '../src/stores/entities/store.entity';
import { Category } from '../src/categories/entities/category.entity';
import { StoreOperatingHours, DayOfWeek } from '../src/store_operating_hours/entities/store_operating_hour.entity';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

describe('Store Operating Hours End-to-End Workflow', () => {
  let app: INestApplication;
  let userRepo: Repository<User>;
  let storeRepo: Repository<Store>;
  let hoursRepo: Repository<StoreOperatingHours>;
  let categoryRepo: Repository<Category>;

  let testCategory: Category;
  let registeredUserId: number;
  let merchantToken: string;
  let createdStoreId: number;

  const testEmail = `merchant.e2e.${Date.now()}@example.com`;
  const testPassword = 'Password123!@#';
  const testFullname = 'E2E Test Merchant';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();

    userRepo = moduleFixture.get<Repository<User>>(getRepositoryToken(User));
    storeRepo = moduleFixture.get<Repository<Store>>(getRepositoryToken(Store));
    hoursRepo = moduleFixture.get<Repository<StoreOperatingHours>>(
      getRepositoryToken(StoreOperatingHours),
    );
    categoryRepo = moduleFixture.get<Repository<Category>>(
      getRepositoryToken(Category),
    );

    // Ensure a baseline category exists in the test database for store association
    let existingCategory = await categoryRepo.findOne({
      where: { name: 'E2E Test Category' },
    });
    if (!existingCategory) {
      existingCategory = await categoryRepo.save(
        categoryRepo.create({ name: 'E2E Test Category' }),
      );
    }
    testCategory = existingCategory;
  }, 45000);

  afterAll(async () => {
    // Clean up created test entities in reverse dependency order
    try {
      if (createdStoreId) {
        await hoursRepo.delete({ store_id: createdStoreId });
        await storeRepo.delete({ id: createdStoreId });
      }
      if (registeredUserId) {
        await userRepo.delete({ id: registeredUserId });
      }
      if (testCategory) {
        await categoryRepo.delete({ id: testCategory.id });
      }
    } catch (cleanupError) {
      console.warn('Error during E2E teardown cleanup:', cleanupError);
    } finally {
      if (app) {
        await app.close();
      }
    }
  }, 30000);

  it('Step 1: Register exactly one user with role: MERCHANT using existing registration endpoint', async () => {
    const registerResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullname: testFullname,
        email: testEmail,
        password: testPassword,
        role: UserRole.MERCHANT,
      })
      .expect(201);

    expect(registerResponse.body).toBeDefined();
    expect(registerResponse.body.user).toBeDefined();
    expect(registerResponse.body.user.email).toBe(testEmail);
    expect(registerResponse.body.user.role).toBe(UserRole.MERCHANT);
    expect(registerResponse.body.token).toBeDefined();

    registeredUserId = registerResponse.body.user.id;
    expect(registeredUserId).toBeGreaterThan(0);
  });

  it('Step 2: Authenticate the newly registered merchant and obtain an access token', async () => {
    const loginResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: testEmail,
        password: testPassword,
      })
      .expect(201);

    expect(loginResponse.body).toBeDefined();
    expect(loginResponse.body.token).toBeDefined();
    expect(typeof loginResponse.body.token).toBe('string');
    expect(loginResponse.body.user).toBeDefined();
    expect(loginResponse.body.user.id).toBe(registeredUserId);
    expect(loginResponse.body.user.role).toBe(UserRole.MERCHANT);

    merchantToken = loginResponse.body.token;
  });

  it('Step 3: Create exactly one store using that authenticated merchant token', async () => {
    const storePayload = {
      name: `WAY Test Store ${Date.now()}`,
      contact_email: `contact.${Date.now()}@testwaystore.com`,
      primary_phone: '+2348011223344',
      address_line: '100 Innovation Drive, Ikeja',
      latitude: 6.5956,
      longitude: 3.3421,
      primary_category_id: testCategory.id,
    };

    const createStoreResponse = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send(storePayload)
      .expect(201);

    expect(createStoreResponse.body).toBeDefined();
    expect(createStoreResponse.body.id).toBeDefined();
    expect(createStoreResponse.body.name).toBe(storePayload.name);
    expect(createStoreResponse.body.merchant_id).toBe(registeredUserId);
    expect(createStoreResponse.body.primary_category_id).toBe(testCategory.id);

    createdStoreId = createStoreResponse.body.id;

    // Verify in database that the store is strictly associated with the merchant
    const dbStore = await storeRepo.findOne({
      where: { id: createdStoreId },
      relations: ['merchant'],
    });
    expect(dbStore).toBeDefined();
    expect(dbStore!.merchant_id).toBe(registeredUserId);
    expect(dbStore!.merchant.id).toBe(registeredUserId);
  });

  it('Step 4: Create operating hours for that store (open day & closed day)', async () => {
    // 4a: Configure an open day (Monday: 08:30:00 to 18:00:00)
    const openDayPayload = {
      store_id: createdStoreId,
      day_of_week: DayOfWeek.MONDAY,
      open_time: '08:30:00',
      close_time: '18:00:00',
      is_closed: false,
    };

    const openDayResponse = await request(app.getHttpServer())
      .post('/api/v1/store-operating-hours')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send(openDayPayload)
      .expect(201);

    expect(openDayResponse.body).toBeDefined();
    expect(openDayResponse.body.store_id).toBe(createdStoreId);
    expect(openDayResponse.body.day_of_week).toBe(DayOfWeek.MONDAY);
    expect(openDayResponse.body.open_time).toBe('08:30:00');
    expect(openDayResponse.body.close_time).toBe('18:00:00');
    expect(openDayResponse.body.is_closed).toBe(false);

    // 4b: Configure a closed day (Sunday: is_closed = true)
    const closedDayPayload = {
      store_id: createdStoreId,
      day_of_week: DayOfWeek.SUNDAY,
      is_closed: true,
    };

    const closedDayResponse = await request(app.getHttpServer())
      .post('/api/v1/store-operating-hours')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send(closedDayPayload)
      .expect(201);

    expect(closedDayResponse.body).toBeDefined();
    expect(closedDayResponse.body.store_id).toBe(createdStoreId);
    expect(closedDayResponse.body.day_of_week).toBe(DayOfWeek.SUNDAY);
    expect(closedDayResponse.body.is_closed).toBe(true);
  });

  it("Step 5 & 6: Retrieve store operating hours via public GET and verify schedule belongs to store", async () => {
    const getHoursResponse = await request(app.getHttpServer())
      .get(`/api/v1/store-operating-hours/store/${createdStoreId}`)
      .expect(200);

    expect(Array.isArray(getHoursResponse.body)).toBe(true);
    expect(getHoursResponse.body.length).toBeGreaterThanOrEqual(2);

    // Verify all returned records belong strictly to the newly created store
    const allBelongToStore = getHoursResponse.body.every(
      (h: StoreOperatingHours) => h.store_id === createdStoreId,
    );
    expect(allBelongToStore).toBe(true);

    // Verify open day (Monday)
    const mondayRecord = getHoursResponse.body.find(
      (h: StoreOperatingHours) => h.day_of_week === DayOfWeek.MONDAY,
    );
    expect(mondayRecord).toBeDefined();
    expect(mondayRecord.open_time).toBe('08:30:00');
    expect(mondayRecord.close_time).toBe('18:00:00');
    expect(mondayRecord.is_closed).toBe(false);

    // Verify closed day (Sunday)
    const sundayRecord = getHoursResponse.body.find(
      (h: StoreOperatingHours) => h.day_of_week === DayOfWeek.SUNDAY,
    );
    expect(sundayRecord).toBeDefined();
    expect(sundayRecord.is_closed).toBe(true);
  });

  it("Step 7: Call store is-open endpoint and verify response structure and behaviour", async () => {
    // 7a: Verify boolean open-status response
    const isOpenResponse = await request(app.getHttpServer())
      .get(`/api/v1/store-operating-hours/store/${createdStoreId}/is-open`)
      .expect(200);

    expect(isOpenResponse.body).toBeDefined();
    expect(typeof isOpenResponse.body.is_open).toBe('boolean');

    // 7b: Verify detailed status structure
    const statusResponse = await request(app.getHttpServer())
      .get(`/api/v1/store-operating-hours/store/${createdStoreId}/status`)
      .expect(200);

    expect(statusResponse.body).toBeDefined();
    expect(typeof statusResponse.body.is_open).toBe('boolean');
    expect(typeof statusResponse.body.is_active).toBe('boolean');
    expect(statusResponse.body).toHaveProperty('is_open_override');
    expect(statusResponse.body).toHaveProperty('current_day');
    expect(statusResponse.body).toHaveProperty('current_time');
    expect(statusResponse.body).toHaveProperty('schedule');
  });
});
