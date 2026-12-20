import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { Product } from './entities/product.entity';
import { Store } from 'src/stores/entities/store.entity';
import { Category } from 'src/categories/entities/category.entity';
import { Upload } from 'src/uploads/entities/upload.entity';
import { User, UserRole } from 'src/users/entities/users.entity';
import {
  FilterOperator,
  paginate,
  PaginateConfig,
  Paginated,
  PaginateQuery,
} from 'nestjs-paginate';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

export const PRODUCT_PAGINATION_CONFIG: PaginateConfig<Product> = {
  sortableColumns: ['id', 'name', 'price', 'stock', 'created_at'],
  nullSort: 'last',
  defaultSortBy: [
    ['created_at', 'DESC'],
    ['id', 'DESC'],
  ],
  searchableColumns: ['name'],
  filterableColumns: {
    category_id: [FilterOperator.EQ, FilterOperator.IN],
    store_id: [FilterOperator.EQ, FilterOperator.IN],
    isAvailable: [FilterOperator.EQ],
  },
  defaultLimit: 20,
  maxLimit: 100,
};

const MAX_STOCK = 4294967295; // MySQL INT UNSIGNED maximum
const MAX_NAME_LENGTH = 150;

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(Store)
    private readonly storeRepo: Repository<Store>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(Upload)
    private readonly uploadRepo: Repository<Upload>,
  ) {}

  /**
   * Ensure caller is an authenticated MERCHANT who owns the store or an ADMIN.
   */
  private async validateStoreOwnership(
    storeId: number,
    currentUser: User,
  ): Promise<Store> {
    if (!currentUser) {
      throw new ForbiddenException('Authentication is required');
    }

    if (
      currentUser.role !== UserRole.ADMIN &&
      currentUser.role !== UserRole.MERCHANT
    ) {
      throw new ForbiddenException(
        'Only merchants and administrators can manage products',
      );
    }

    if (!Number.isInteger(storeId) || storeId < 1) {
      throw new BadRequestException('storeId must be a positive integer');
    }

    const store = await this.storeRepo.findOne({
      where: { id: storeId },
    });

    if (!store) {
      throw new NotFoundException(`Store with ID ${storeId} not found`);
    }

    if (
      currentUser.role !== UserRole.ADMIN &&
      store.merchant_id !== currentUser.id
    ) {
      throw new ForbiddenException(
        'You do not have permission to manage products for this store',
      );
    }

    return store;
  }

  /**
   * Ensure supplied category ID references an existing Category record.
   */
  private async validateCategory(categoryId: unknown): Promise<Category> {
    if (
      typeof categoryId !== 'number' ||
      !Number.isInteger(categoryId) ||
      categoryId < 1
    ) {
      throw new BadRequestException('categoryId must be a positive integer');
    }

    const category = await this.categoryRepo.findOne({
      where: { id: categoryId },
    });

    if (!category) {
      throw new BadRequestException(`Category with ID ${categoryId} not found`);
    }

    return category;
  }

  /**
   * Ensure supplied imageId refers to an existing image Upload the caller is authorised to assign.
   */
  private async validateProductImage(
    imageId: unknown,
    currentUser: User,
  ): Promise<Upload> {
    if (
      typeof imageId !== 'number' ||
      !Number.isInteger(imageId) ||
      imageId < 1
    ) {
      throw new BadRequestException('imageId must be a positive integer');
    }

    const upload = await this.uploadRepo.findOne({
      where: { id: imageId },
    });

    if (!upload) {
      throw new BadRequestException(
        `Product image upload with ID ${imageId} not found`,
      );
    }

    if (upload.resource_type !== 'image') {
      throw new BadRequestException('Product image must be an image');
    }

    if (currentUser.role === UserRole.ADMIN) {
      return upload;
    }

    if (
      upload.uploaded_by_user_id === undefined ||
      upload.uploaded_by_user_id === null
    ) {
      throw new ForbiddenException(
        'Uploads without verified ownership can only be assigned by an administrator',
      );
    }

    if (upload.uploaded_by_user_id !== currentUser.id) {
      throw new ForbiddenException(
        'You do not have permission to use an upload created by another user as a product image',
      );
    }

    return upload;
  }

  /**
   * Validate product name presence and max length.
   */
  private validateAndNormalizeName(name: unknown): string {
    if (typeof name !== 'string') {
      throw new BadRequestException('Product name must be a string');
    }

    const trimmed = name.trim();
    if (!trimmed) {
      throw new BadRequestException('Product name is required');
    }

    if (trimmed.length > MAX_NAME_LENGTH) {
      throw new BadRequestException(
        `Product name must not exceed ${MAX_NAME_LENGTH} characters`,
      );
    }

    return trimmed;
  }

  /**
   * Validate and normalize monetary price for DECIMAL(10,2) storage.
   */
  private validateAndNormalizePrice(price: unknown): string {
    if (typeof price !== 'string' && typeof price !== 'number') {
      throw new BadRequestException(
        'Price must be a valid non-negative decimal with at most 2 decimal places',
      );
    }

    if (typeof price === 'number' && !Number.isFinite(price)) {
      throw new BadRequestException(
        'Price must be a valid non-negative decimal with at most 2 decimal places',
      );
    }

    const raw = String(price).trim();
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
      throw new BadRequestException(
        'Price must be a valid non-negative decimal with at most 2 decimal places',
      );
    }

    const [intPartRaw, decPartRaw = ''] = raw.split('.');
    const intPart = intPartRaw.replace(/^0+(?=\d)/, '');

    if (intPart.length > 8) {
      throw new BadRequestException(
        'Price exceeds maximum supported DECIMAL(10,2) value of 99999999.99',
      );
    }

    return `${intPart}.${decPartRaw.padEnd(2, '0')}`;
  }

  /**
   * Validate stock quantity is a non-negative integer within unsigned INT range.
   */
  private validateStock(stock: unknown): number {
    if (
      typeof stock !== 'number' ||
      !Number.isInteger(stock) ||
      stock < 0 ||
      stock > MAX_STOCK
    ) {
      throw new BadRequestException('Stock must be a non-negative integer');
    }

    return stock;
  }

  private createPublicProductQueryBuilder(): SelectQueryBuilder<Product> {
    return this.productRepo
      .createQueryBuilder('product')
      .innerJoin('product.store', 'store')
      .addSelect(['store.id', 'store.name', 'store.slug', 'store.is_active'])
      .leftJoinAndSelect('product.category', 'category')
      .leftJoin('product.image', 'image')
      .addSelect(['image.id', 'image.url', 'image.type', 'image.resource_type'])
      .where('store.is_active = :storeIsActive', { storeIsActive: true })
      .andWhere('store.deleted_at IS NULL')
      .andWhere('product.isAvailable = :publicAvailable', {
        publicAvailable: true,
      });
  }

  private async executeDbOperation<T>(
    operation: () => Promise<T>,
    failureMessage: string,
  ): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(failureMessage, error);
      throw new InternalServerErrorException(failureMessage);
    }
  }

  /**
   * Create a product inside a store owned by the authenticated merchant (or any store for ADMIN).
   */
  async create(
    storeId: number,
    currentUser: User,
    dto: CreateProductDto,
  ): Promise<Product> {
    await this.validateStoreOwnership(storeId, currentUser);

    const name = this.validateAndNormalizeName(dto.name);
    const price = this.validateAndNormalizePrice(dto.price);

    let description: string | undefined;
    if (dto.description !== undefined && dto.description !== null) {
      if (typeof dto.description !== 'string') {
        throw new BadRequestException('Description must be a string');
      }
      description = dto.description;
    }

    const stock = dto.stock !== undefined ? this.validateStock(dto.stock) : 0;

    let isAvailable = true;
    if (dto.isAvailable !== undefined) {
      if (typeof dto.isAvailable !== 'boolean') {
        throw new BadRequestException('isAvailable must be a boolean');
      }
      isAvailable = dto.isAvailable;
    }

    let categoryId: number | undefined;
    if (dto.categoryId !== undefined && dto.categoryId !== null) {
      const category = await this.validateCategory(dto.categoryId);
      categoryId = category.id;
    }

    let imageId: number | undefined;
    if (dto.imageId !== undefined && dto.imageId !== null) {
      const upload = await this.validateProductImage(dto.imageId, currentUser);
      imageId = upload.id;
    }

    const product = this.productRepo.create({
      store_id: storeId,
      category_id: categoryId,
      image_id: imageId,
      name,
      description,
      price,
      stock,
      isAvailable,
    });

    return await this.executeDbOperation(
      () => this.productRepo.save(product),
      'Failed to save product',
    );
  }

  /**
   * Update a product belonging to the specified store.
   */
  async update(
    storeId: number,
    productId: number,
    currentUser: User,
    dto: UpdateProductDto,
  ): Promise<Product> {
    await this.validateStoreOwnership(storeId, currentUser);

    if (!Number.isInteger(productId) || productId < 1) {
      throw new BadRequestException('productId must be a positive integer');
    }

    const product = await this.productRepo.findOne({
      where: { id: productId },
    });

    if (!product || product.store_id !== storeId) {
      throw new NotFoundException(
        `Product with ID ${productId} not found in store ${storeId}`,
      );
    }

    if (dto.name !== undefined) {
      product.name = this.validateAndNormalizeName(dto.name);
    }

    if (dto.description !== undefined) {
      if (dto.description === null) {
        (product as unknown as { description: string | null }).description =
          null;
      } else if (typeof dto.description !== 'string') {
        throw new BadRequestException('Description must be a string');
      } else {
        product.description = dto.description;
      }
    }

    if (dto.price !== undefined) {
      product.price = this.validateAndNormalizePrice(dto.price);
    }

    if (dto.stock !== undefined) {
      product.stock = this.validateStock(dto.stock);
    }

    if (dto.isAvailable !== undefined) {
      if (typeof dto.isAvailable !== 'boolean') {
        throw new BadRequestException('isAvailable must be a boolean');
      }
      product.isAvailable = dto.isAvailable;
    }

    if (dto.categoryId !== undefined) {
      if (dto.categoryId === null) {
        (product as unknown as { category_id: number | null }).category_id =
          null;
        product.category = undefined;
      } else {
        const category = await this.validateCategory(dto.categoryId);
        product.category_id = category.id;
      }
    }

    if (dto.imageId !== undefined) {
      if (dto.imageId === null) {
        (product as unknown as { image_id: number | null }).image_id = null;
        product.image = undefined;
      } else {
        if (
          typeof dto.imageId !== 'number' ||
          !Number.isInteger(dto.imageId) ||
          dto.imageId < 1
        ) {
          throw new BadRequestException('imageId must be a positive integer');
        }
        if (dto.imageId !== product.image_id) {
          const upload = await this.validateProductImage(
            dto.imageId,
            currentUser,
          );
          product.image_id = upload.id;
          product.image = undefined;
        }
      }
    }

    return await this.executeDbOperation(
      () => this.productRepo.save(product),
      'Failed to save product',
    );
  }

  /**
   * Delete a product belonging to the specified store.
   * Does not cascade-delete Upload assets.
   */
  async remove(
    storeId: number,
    productId: number,
    currentUser: User,
  ): Promise<{ message: string }> {
    await this.validateStoreOwnership(storeId, currentUser);

    if (!Number.isInteger(productId) || productId < 1) {
      throw new BadRequestException('productId must be a positive integer');
    }

    const product = await this.productRepo.findOne({
      where: { id: productId },
    });

    if (!product || product.store_id !== storeId) {
      throw new NotFoundException(
        `Product with ID ${productId} not found in store ${storeId}`,
      );
    }

    await this.executeDbOperation(
      () => this.productRepo.delete(product.id),
      'Failed to delete product',
    );

    return {
      message: `Product ${productId} deleted successfully`,
    };
  }

  /**
   * Publicly retrieve a single available product from an active store.
   */
  async findOne(id: number): Promise<Product> {
    if (!Number.isInteger(id) || id < 1) {
      throw new BadRequestException('Product ID must be a positive integer');
    }

    const product = await this.executeDbOperation(
      () =>
        this.createPublicProductQueryBuilder()
          .andWhere('product.id = :id', { id })
          .getOne(),
      'Failed to fetch product',
    );

    if (!product) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }

    return product;
  }

  /**
   * Publicly browse products belonging to a specific store with combined filters & pagination.
   */
  async findByStore(
    storeId: number,
    query: PaginateQuery = { path: '' },
  ): Promise<Paginated<Product>> {
    if (!Number.isInteger(storeId) || storeId < 1) {
      throw new BadRequestException('storeId must be a positive integer');
    }

    const store = await this.storeRepo.findOne({
      where: { id: storeId },
    });

    if (!store) {
      throw new NotFoundException(`Store with ID ${storeId} not found`);
    }

    const qb = this.createPublicProductQueryBuilder().andWhere(
      'product.store_id = :storeId',
      { storeId },
    );

    return this.executePaginate(query, qb, storeId);
  }

  /**
   * Publicly browse available products from active stores with combinable filters & pagination.
   */
  async findAll(
    query: PaginateQuery = { path: '' },
  ): Promise<Paginated<Product>> {
    const qb = this.createPublicProductQueryBuilder();
    return this.executePaginate(query, qb);
  }

  private validatePositiveIntFilterValue(
    rawValue: unknown,
    fieldName: string,
  ): void {
    const validateSinglePositiveInt = (val: unknown): boolean => {
      if (typeof val === 'number') {
        return Number.isSafeInteger(val) && val >= 1;
      }
      if (typeof val !== 'string') {
        return false;
      }
      const trimmed = val.trim();
      if (!/^\d+$/.test(trimmed)) {
        return false;
      }
      const parsed = Number(trimmed);
      return Number.isSafeInteger(parsed) && parsed >= 1;
    };

    const validateToken = (token: unknown): boolean => {
      if (typeof token === 'number') {
        return validateSinglePositiveInt(token);
      }
      if (typeof token !== 'string') {
        return false;
      }
      const trimmed = token.trim();
      if (!trimmed) {
        return false;
      }
      if (trimmed.startsWith('$in:')) {
        const list = trimmed.slice(4).split(',');
        return (
          list.length > 0 &&
          list.every((item) => validateSinglePositiveInt(item))
        );
      }
      if (trimmed.startsWith('$eq:')) {
        return validateSinglePositiveInt(trimmed.slice(4));
      }
      return validateSinglePositiveInt(trimmed);
    };

    const valid = Array.isArray(rawValue)
      ? rawValue.length > 0 && rawValue.every((item) => validateToken(item))
      : validateToken(rawValue);

    if (!valid) {
      throw new BadRequestException(`${fieldName} must be a positive integer`);
    }
  }

  private async executePaginate(
    query: PaginateQuery,
    qb: SelectQueryBuilder<Product>,
    scopedStoreId?: number,
  ): Promise<Paginated<Product>> {
    const raw = (query || {}) as unknown as Record<string, unknown>;
    const normalizedFilter: Record<string, string | string[]> = query?.filter
      ? { ...query.filter }
      : {};

    const normalizedQuery: PaginateQuery = {
      ...query,
      filter: normalizedFilter,
    };

    if (raw.search) {
      // eslint-disable-next-line @typescript-eslint/no-base-to-string
      normalizedQuery.search = String(raw.search).trim();
    }

    // Category filter mapping & validation
    if (normalizedFilter.categoryId !== undefined) {
      this.validatePositiveIntFilterValue(
        normalizedFilter.categoryId,
        'categoryId',
      );
      normalizedFilter.category_id = normalizedFilter.categoryId;
      delete normalizedFilter.categoryId;
    } else if (normalizedFilter.category_id !== undefined) {
      this.validatePositiveIntFilterValue(
        normalizedFilter.category_id,
        'categoryId',
      );
    } else if (raw.categoryId !== undefined) {
      this.validatePositiveIntFilterValue(raw.categoryId, 'categoryId');
      // eslint-disable-next-line @typescript-eslint/no-base-to-string, @typescript-eslint/restrict-template-expressions
      normalizedFilter.category_id = `$eq:${raw.categoryId}`;
    }

    // Store filter mapping & validation
    if (scopedStoreId !== undefined) {
      delete normalizedFilter.store_id;
      delete normalizedFilter.storeId;
    } else {
      if (normalizedFilter.storeId !== undefined) {
        this.validatePositiveIntFilterValue(
          normalizedFilter.storeId,
          'storeId',
        );
        normalizedFilter.store_id = normalizedFilter.storeId;
        delete normalizedFilter.storeId;
      } else if (normalizedFilter.store_id !== undefined) {
        this.validatePositiveIntFilterValue(
          normalizedFilter.store_id,
          'storeId',
        );
      } else if (raw.storeId !== undefined) {
        this.validatePositiveIntFilterValue(raw.storeId, 'storeId');
        // eslint-disable-next-line @typescript-eslint/no-base-to-string, @typescript-eslint/restrict-template-expressions
        normalizedFilter.store_id = `$eq:${raw.storeId}`;
      }
    }

    // isAvailable public handling
    const isAvailableVal: unknown =
      normalizedFilter.isAvailable ?? raw.isAvailable;
    if (
      isAvailableVal === false ||
      isAvailableVal === 'false' ||
      isAvailableVal === '$eq:false'
    ) {
      qb.andWhere('product.isAvailable = :filterAvailable', {
        filterAvailable: false,
      });
    }
    if (normalizedFilter.isAvailable !== undefined) {
      delete normalizedFilter.isAvailable;
    }

    // inStock handling
    const inStockVal: unknown = normalizedFilter.inStock ?? raw.inStock;
    if (inStockVal !== undefined) {
      if (
        inStockVal === true ||
        inStockVal === 'true' ||
        inStockVal === '$eq:true'
      ) {
        qb.andWhere('product.stock > 0');
      } else if (
        inStockVal === false ||
        inStockVal === 'false' ||
        inStockVal === '$eq:false'
      ) {
        qb.andWhere('product.stock = 0');
      }
      if (normalizedFilter.inStock !== undefined) {
        delete normalizedFilter.inStock;
      }
    }

    if (Object.keys(normalizedFilter).length > 0) {
      normalizedQuery.filter = normalizedFilter;
    } else {
      delete normalizedQuery.filter;
    }

    return await this.executeDbOperation(
      () => paginate(normalizedQuery, qb, PRODUCT_PAGINATION_CONFIG),
      'Failed to fetch products',
    );
  }
}
