import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Product } from './entities/product.entity';
import { Store } from 'src/stores/entities/store.entity';
import { Category } from 'src/categories/entities/category.entity';
import { Upload } from 'src/uploads/entities/upload.entity';
import { User } from 'src/users/entities/users.entity';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Product, Store, Category, Upload, User])],
  controllers: [ProductsController],
  providers: [ProductsService],
  exports: [ProductsService, TypeOrmModule],
})
export class ProductsModule {}
