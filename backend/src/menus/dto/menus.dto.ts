import {
  IsDateString,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsNumber,
  Min,
  IsArray,
  IsBoolean,
} from 'class-validator';

export class CreateMenuDto {
  @IsDateString()
  @IsNotEmpty()
  publishDate: string;
}

export class CreateDishDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  /** Whole shillings, because M-Pesa takes nothing smaller. */
  @IsInt()
  @Min(1)
  price: number;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  dietaryTags?: string[];

  @IsNumber()
  @Min(0)
  preparedQuantity: number;

  @IsString()
  @IsOptional()
  imageUrl?: string;
}

export class UpdateDishDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  price?: number;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  dietaryTags?: string[];

  @IsNumber()
  @IsOptional()
  preparedQuantity?: number;

  @IsNumber()
  @IsOptional()
  addedQuantity?: number;

  @IsString()
  @IsOptional()
  imageUrl?: string;

  @IsBoolean()
  @IsOptional()
  isSoldOut?: boolean;
}
