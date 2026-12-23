import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

/** Safaricom's limit for one transaction, in KES (raised August 2023). */
const MAX_MPESA_AMOUNT = 250_000;

export class TriggerStkPushDto {
  @IsUUID()
  @IsNotEmpty()
  orderId: string;
}

export class ProcessPaymentDto {
  @IsUUID()
  @IsNotEmpty()
  orderId: string;

  @IsIn(['MPESA', 'WALLET'])
  method: 'MPESA' | 'WALLET';

  @IsBoolean()
  useWallet: boolean;
}

export class TopUpWalletDto {
  @IsInt()
  @Min(1)
  @Max(MAX_MPESA_AMOUNT)
  amount: number;
}
