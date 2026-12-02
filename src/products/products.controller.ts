import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Paginate, type PaginateQuery, Paginated } from 'nestjs-paginate';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { Product } from './entities/product.entity';
import { JwtAuthGuard } from 'src/auth/guard/auth.guard';
import { RolesGuard } from 'src/auth/guard/roles.guard';
import { Roles } from 'src/auth/decorator/roles.decorator';
import { User, UserRole } from 'src/users/entities/users.entity';

@Controller()
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  /**
   * Merchant / Admin: Create a product in a store
   */
  @Post('stores/:storeId/products')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MERCHANT, UserRole.ADMIN)
  async create(
    @Param('storeId', ParseIntPipe) storeId: number,
    @Req() req: { user: User },
    @Body() dto: CreateProductDto,
  ): Promise<Product> {
    return this.productsService.create(storeId, req.user, dto);
  }

  /**
   * Merchant / Admin: Update a product in a store
   */
  @Patch('stores/:storeId/products/:productId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MERCHANT, UserRole.ADMIN)
  async update(
    @Param('storeId', ParseIntPipe) storeId: number,
    @Param('productId', ParseIntPipe) productId: number,
    @Req() req: { user: User },
    @Body() dto: UpdateProductDto,
  ): Promise<Product> {
    return this.productsService.update(storeId, productId, req.user, dto);
  }

  /**
   * Merchant / Admin: Delete a product in a store
   */
  @Delete('stores/:storeId/products/:productId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MERCHANT, UserRole.ADMIN)
  async remove(
    @Param('storeId', ParseIntPipe) storeId: number,
    @Param('productId', ParseIntPipe) productId: number,
    @Req() req: { user: User },
  ): Promise<{ message: string }> {
    return this.productsService.remove(storeId, productId, req.user);
  }

  /**
   * Public: Browse all available products from active stores with filters & pagination
   */
  @Get('products')
  async findAll(@Paginate() query: PaginateQuery): Promise<Paginated<Product>> {
    return this.productsService.findAll(query);
  }

  /**
   * Public: View a single available product from an active store
   */
  @Get('products/:id')
  async findOne(@Param('id', ParseIntPipe) id: number): Promise<Product> {
    return this.productsService.findOne(id);
  }

  /**
   * Public: Browse products belonging to a specific store
   */
  @Get('stores/:storeId/products')
  async findByStore(
    @Param('storeId', ParseIntPipe) storeId: number,
    @Paginate() query: PaginateQuery,
  ): Promise<Paginated<Product>> {
    return this.productsService.findByStore(storeId, query);
  }
}
