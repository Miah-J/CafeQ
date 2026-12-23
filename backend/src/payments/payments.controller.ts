import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { PaymentsService } from './payments.service';
import type { MpesaCallbackPayload } from './payments.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { PublicUser } from '../users/users.service';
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

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('pay')
  @UseGuards(JwtAuthGuard)
  async processPayment(
    @CurrentUser() user: PublicUser,
    @Body() dto: ProcessPaymentDto,
  ) {
    return this.paymentsService.processPayment(
      user.id,
      dto.orderId,
      dto.method,
      dto.useWallet,
    );
  }

  @Post('stk-push')
  @UseGuards(JwtAuthGuard)
  async triggerStkPush(
    @CurrentUser() user: PublicUser,
    @Body() dto: TriggerStkPushDto,
  ) {
    return this.paymentsService.triggerStkPush(dto.orderId, user.id);
  }

  @Post('wallet/topup')
  @UseGuards(JwtAuthGuard)
  async triggerWalletTopUp(
    @CurrentUser() user: PublicUser,
    @Body() dto: TopUpWalletDto,
  ) {
    return this.paymentsService.triggerWalletTopUp(user.id, dto.amount);
  }

  @Get('wallet/balance')
  @UseGuards(JwtAuthGuard)
  async getWalletBalance(@CurrentUser() user: PublicUser) {
    const balance = await this.paymentsService.getWalletBalance(user.id);
    return { balance };
  }

  @Get('history')
  @UseGuards(JwtAuthGuard)
  async getTransactionHistory(@CurrentUser() user: PublicUser) {
    return this.paymentsService.getTransactionHistory(user.id);
  }

  @Get('status/:orderId')
  @UseGuards(JwtAuthGuard)
  async getPaymentStatus(
    @CurrentUser() user: PublicUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.paymentsService.getPaymentStatus(orderId, user);
  }

  @Get('status/payment/:paymentId')
  @UseGuards(JwtAuthGuard)
  async getPaymentStatusByPaymentId(
    @CurrentUser() user: PublicUser,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ) {
    return this.paymentsService.getPaymentStatusByPaymentId(paymentId, user);
  }

  @Post(['mpesa/callback', 'mpesa/callback/:key'])
  @HttpCode(HttpStatus.OK)
  @UsePipes(
    new ValidationPipe({ whitelist: false, forbidNonWhitelisted: false }),
  )
  async mpesaCallback(
    @Body() payload: MpesaCallbackPayload,
    @Param('key') key?: string,
  ) {
    await this.paymentsService.handleCallback(payload, key);
    return { ResultCode: 0, ResultDesc: 'Success' };
  }
}
