import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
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

  private mergeQueryFilterAliases(
    query: PaginateQuery,
    aliases: Record<string, string | undefined>,
  ): PaginateQuery {
    const entries = Object.entries(aliases).filter(
      ([, value]) => value !== undefined && value !== '',
    ) as [string, string][];

    if (entries.length === 0) {
      return query;
    }

    const filter = { ...(query.filter ?? {}) };
    for (const [key, value] of entries) {
      if (filter[key] === undefined) {
        filter[key] = value;
      }
    }

    return { ...query, filter };
  }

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
  async findAll(
    @Paginate() query: PaginateQuery,
    @Query('storeId') storeId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('isAvailable') isAvailable?: string,
    @Query('inStock') inStock?: string,
  ): Promise<Paginated<Product>> {
    return this.productsService.findAll(
      this.mergeQueryFilterAliases(query, {
        storeId,
        categoryId,
        isAvailable,
        inStock,
      }),
    );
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
    @Query('categoryId') categoryId?: string,
    @Query('isAvailable') isAvailable?: string,
    @Query('inStock') inStock?: string,
  ): Promise<Paginated<Product>> {
    return this.productsService.findByStore(
      storeId,
      this.mergeQueryFilterAliases(query, {
        categoryId,
        isAvailable,
        inStock,
      }),
    );
  }
}
