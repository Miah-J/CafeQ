import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { CreateOrderDto, CreateCashierOrderDto } from './dto/orders.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { type PublicUser, UsersService } from '../users/users.service';

@Controller('orders')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly usersService: UsersService,
  ) {}

  @Post()
  async createOrder(
    @CurrentUser() user: PublicUser,
    @Body() dto: CreateOrderDto,
  ) {
    return this.ordersService.createOrder(user.id, dto);
  }

  @Get(':id')
  async getOrderById(
    @CurrentUser() user: PublicUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.ordersService.getOrderForUser(id, user);
  }

  @Get('student/:studentNumber')
  @UseGuards(RolesGuard)
  @Roles('Cashier')
  async lookupStudent(@Param('studentNumber') studentNumber: string) {
    const student = await this.usersService.findStudentByNumber(studentNumber);
    if (!student) {
      return { found: false };
    }
    return {
      found: true,
      id: student.id,
      fullName: student.fullName,
      studentNumber: student.studentNumber,
    };
  }

  @Post('cashier')
  @UseGuards(RolesGuard)
  @Roles('Cashier')
  async createCashierOrder(
    @CurrentUser() cashier: PublicUser,
    @Body() dto: CreateCashierOrderDto,
  ) {
    return this.ordersService.createCashierOrder(dto, cashier.id);
  }
}
