import { Test, TestingModule } from '@nestjs/testing';
import { JwtModule } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ProductsModule } from './products.module';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { Product } from './entities/product.entity';
import { Store } from 'src/stores/entities/store.entity';
import { Category } from 'src/categories/entities/category.entity';
import { Upload } from 'src/uploads/entities/upload.entity';
import { User } from 'src/users/entities/users.entity';

describe('ProductsModule', () => {
  let moduleRef: TestingModule;

  beforeEach(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ global: true, secret: 'test-secret' }),
        ProductsModule,
      ],
    })
      .overrideProvider(getRepositoryToken(Product))
      .useValue({})
      .overrideProvider(getRepositoryToken(Store))
      .useValue({})
      .overrideProvider(getRepositoryToken(Category))
      .useValue({})
      .overrideProvider(getRepositoryToken(Upload))
      .useValue({})
      .overrideProvider(getRepositoryToken(User))
      .useValue({})
      .compile();
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('should resolve ProductsController, ProductsService and all required entity repositories', () => {
    expect(moduleRef.get(ProductsController)).toBeInstanceOf(
      ProductsController,
    );
    expect(moduleRef.get(ProductsService)).toBeInstanceOf(ProductsService);
    expect(moduleRef.get(getRepositoryToken(Product))).toBeDefined();
    expect(moduleRef.get(getRepositoryToken(Store))).toBeDefined();
    expect(moduleRef.get(getRepositoryToken(Category))).toBeDefined();
    expect(moduleRef.get(getRepositoryToken(Upload))).toBeDefined();
    expect(moduleRef.get(getRepositoryToken(User))).toBeDefined();
  });
});
