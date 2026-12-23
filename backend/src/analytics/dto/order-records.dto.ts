import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class OrderPageQueryDto {
  /** Starts at 1, with the newest orders. */
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page: number = 1;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 50;
}

export class OrderRecordDto {
  orderId: string;
  /** "Walk-In" for a counter sale without an account. */
  userId: string;
  totalAmount: number;
  status: string;
  pointsRedeemed: number;
  /** Methods joined with a plus, or "N/A" while nothing is paid. */
  paymentMethod: string;
  transactionReference: string;
  createdAt: Date;
}

export class OrderPageDto {
  records: OrderRecordDto[];
  /** Orders on all pages. */
  total: number;
  page: number;
  pageSize: number;
}
