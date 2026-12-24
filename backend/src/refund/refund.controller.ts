import {
  Controller,
  Post,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { RefundService } from './refund.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ClosedInDemo } from '../demo/closed-in-demo';
import { Roles } from '../auth/decorators/roles.decorator';

@Controller('refund')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RefundController {
  constructor(private readonly refundService: RefundService) {}

  @Post('trigger')
  @ClosedInDemo()
  @Roles('Admin')
  async triggerRefunds() {
    const stats = await this.refundService.processUncollectedRefunds();
    return {
      success: true,
      message: 'Uncollected items refund job completed successfully',
      stats,
    };
  }

  @Post('order/:orderId')
  @Roles('Admin')
  async refundSingleOrder(@Param('orderId', ParseUUIDPipe) orderId: string) {
    const stats = await this.refundService.refundSingleOrder(orderId);
    return {
      success: true,
      message: `Order ${orderId} refunded successfully`,
      stats,
    };
  }
}
