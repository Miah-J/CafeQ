import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ClosedInDemo } from '../demo/closed-in-demo';
import { AnalyticsService } from './analytics.service';
import type { Granularity } from './analytics.service';
import { toCsv } from './csv';
import { CreateAcademicEventDto } from './dto/academic-event.dto';
import { OrderPageDto, OrderPageQueryDto } from './dto/order-records.dto';

const WEEK = 7 * 24 * 60 * 60 * 1000;

@Controller('analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Admin')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('revenue')
  getRevenue() {
    return this.analytics.getRevenue();
  }

  @Get('orders')
  getOrdersStats() {
    return this.analytics.getOrderStats();
  }

  @Get('low-stock')
  async getLowStockAlerts() {
    return { alerts: await this.analytics.getLowStock() };
  }

  /** One page of orders, newest first. */
  @Get('records')
  getOrderRecords(
    @Query() { page, pageSize }: OrderPageQueryDto,
  ): Promise<OrderPageDto> {
    return this.analytics.getOrderPage(page, pageSize);
  }

  @Get('dashboard')
  async getDashboardData(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('granularity') granularity: Granularity = 'daily',
  ) {
    const end = parseDate(endDate) ?? new Date();
    const start = parseDate(startDate) ?? new Date(end.getTime() - WEEK);

    const [
      kpi,
      overview,
      hourly,
      menu,
      payment,
      fulfillment,
      behavior,
      inventory,
    ] = await Promise.all([
      this.analytics.getKpiStats(),
      this.analytics.getOrderOverview(start, end, granularity),
      this.analytics.getHourlyDistribution(start, end),
      this.analytics.getMenuPerformance(start, end),
      this.analytics.getPaymentHealth(start, end),
      this.analytics.getFulfillmentStats(start, end),
      this.analytics.getUserBehavior(start, end),
      this.analytics.getInventoryStats(start, end),
    ]);
    return {
      kpi,
      overview,
      hourly,
      menu,
      payment,
      fulfillment,
      behavior,
      inventory,
    };
  }

  /** Every order in the range, or every order there is. */
  @Get('export-csv')
  @Header('Content-Type', 'text/csv')
  @Header('Content-Disposition', 'attachment; filename=cafeq_orders.csv')
  async exportCsv(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ): Promise<string> {
    const records = await this.analytics.getOrderRecords({
      start: parseDate(startDate),
      end: parseDate(endDate),
    });
    return toCsv(
      [
        'Order ID',
        'User ID',
        'Total Amount',
        'Status',
        'Points Redeemed',
        'Payment Method',
        'Transaction Reference',
        'Created At',
      ],
      records.map((record) => [
        record.orderId,
        record.userId,
        record.totalAmount,
        record.status,
        record.pointsRedeemed,
        record.paymentMethod,
        record.transactionReference,
        record.createdAt,
      ]),
    );
  }

  @Get('academic-events')
  getAcademicEvents() {
    return this.analytics.getAcademicEvents();
  }

  @Post('academic-events')
  @ClosedInDemo()
  createAcademicEvent(@Body() dto: CreateAcademicEventDto) {
    // Out-of-range days such as 2026-02-31 give an invalid date.
    if (!(new Date(dto.startDate) <= new Date(dto.endDate))) {
      throw new BadRequestException('The event must end after it starts');
    }
    return this.analytics.createAcademicEvent(dto);
  }

  @Delete('academic-events/:id')
  @ClosedInDemo()
  async deleteAcademicEvent(@Param('id', ParseUUIDPipe) id: string) {
    await this.analytics.deleteAcademicEvent(id);
    return { success: true };
  }
}

function parseDate(text?: string): Date | undefined {
  if (!text) return undefined;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`Not a date: ${text}`);
  }
  return date;
}
