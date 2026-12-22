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
import { IsUUID, IsNotEmpty } from 'class-validator';

export class TriggerStkPushDto {
  @IsUUID()
  @IsNotEmpty()
  orderId: string;
}

export class ProcessPaymentDto {
  @IsUUID()
  @IsNotEmpty()
  orderId: string;

  @IsNotEmpty()
  method: 'MPESA' | 'WALLET';

  @IsNotEmpty()
  useWallet: boolean;
}

export class TopUpWalletDto {
  @IsNotEmpty()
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
    return this.paymentsService.triggerWalletTopUp(user.id, Number(dto.amount));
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

  @Post('mpesa/callback')
  @HttpCode(HttpStatus.OK)
  @UsePipes(
    new ValidationPipe({ whitelist: false, forbidNonWhitelisted: false }),
  )
  async mpesaCallback(@Body() payload: MpesaCallbackPayload) {
    await this.paymentsService.handleCallback(payload);
    return { ResultCode: 0, ResultDesc: 'Success' };
  }

  @Post('mock-callback')
  @HttpCode(HttpStatus.OK)
  @UsePipes(
    new ValidationPipe({ whitelist: false, forbidNonWhitelisted: false }),
  )
  async mockCallback(@Body() payload: MpesaCallbackPayload) {
    await this.paymentsService.handleCallback(payload);
    return { ResultCode: 0, ResultDesc: 'Success' };
  }
}
