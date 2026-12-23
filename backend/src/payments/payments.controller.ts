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
import { ApiBearerAuth } from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import type { MpesaCallbackPayload } from './payments.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { PublicUser } from '../users/users.service';
import {
  ProcessPaymentDto,
  TopUpWalletDto,
  TriggerStkPushDto,
} from './dto/payments.dto';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('pay')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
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
  @ApiBearerAuth()
  async triggerStkPush(
    @CurrentUser() user: PublicUser,
    @Body() dto: TriggerStkPushDto,
  ) {
    return this.paymentsService.triggerStkPush(dto.orderId, user.id);
  }

  @Post('wallet/topup')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async triggerWalletTopUp(
    @CurrentUser() user: PublicUser,
    @Body() dto: TopUpWalletDto,
  ) {
    return this.paymentsService.triggerWalletTopUp(user.id, dto.amount);
  }

  @Get('wallet/balance')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getWalletBalance(@CurrentUser() user: PublicUser) {
    const balance = await this.paymentsService.getWalletBalance(user.id);
    return { balance };
  }

  @Get('history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getTransactionHistory(@CurrentUser() user: PublicUser) {
    return this.paymentsService.getTransactionHistory(user.id);
  }

  @Get('status/:orderId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getPaymentStatus(
    @CurrentUser() user: PublicUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.paymentsService.getPaymentStatus(orderId, user);
  }

  @Get('status/payment/:paymentId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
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
