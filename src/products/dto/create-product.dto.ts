import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'isValidProductPrice', async: false })
export class IsValidProductPriceConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown): boolean {
    if (typeof value !== 'string' && typeof value !== 'number') {
      return false;
    }

    if (typeof value === 'number' && !Number.isFinite(value)) {
      return false;
    }

    const trimmed = String(value).trim();
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      return false;
    }

    const [integerPart] = trimmed.split('.');
    const normalizedInt = integerPart.replace(/^0+(?=\d)/, '');
    return normalizedInt.length <= 8;
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be a valid non-negative decimal with at most 2 decimal places (max 99999999.99)`;
  }
}

export class CreateProductDto {
  @IsString()
  @IsNotEmpty({ message: 'Product name is required' })
  @MaxLength(150, { message: 'Product name must not exceed 150 characters' })
  name!: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsNotEmpty({ message: 'Product price is required' })
  @Validate(IsValidProductPriceConstraint)
  price!: string | number;

  @IsInt({ message: 'stock must be an integer' })
  @Min(0, { message: 'stock must be a non-negative integer' })
  @IsOptional()
  stock?: number;

  @IsInt({ message: 'categoryId must be an integer' })
  @Min(1, { message: 'categoryId must be a positive integer' })
  @IsOptional()
  categoryId?: number | null;

  @IsInt({ message: 'imageId must be an integer' })
  @Min(1, { message: 'imageId must be a positive integer' })
  @IsOptional()
  imageId?: number | null;

  @IsBoolean({ message: 'isAvailable must be a boolean' })
  @IsOptional()
  isAvailable?: boolean;
}
