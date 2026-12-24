import {
  Controller,
  Post,
  Body,
  Get,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import {
  RegisterStudentDto,
  ProvisionUserDto,
  LoginDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  SendOtpDto,
} from './dto/auth.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { Roles } from './decorators/roles.decorator';
import { ClosedInDemo } from '../demo/closed-in-demo';
import { CurrentUser } from './decorators/current-user.decorator';

@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register/send-otp')
  @ClosedInDemo()
  async sendOtp(@Body() dto: SendOtpDto) {
    return this.authService.sendOtp(dto);
  }

  @Post('register')
  @ClosedInDemo()
  async register(@Body() dto: RegisterStudentDto) {
    return this.authService.registerStudent({
      email: dto.email,
      passwordRaw: dto.password,
      fullName: dto.fullName,
      phoneNumber: dto.phoneNumber,
      studentNumber: dto.studentNumber,
      emailOtp: dto.emailOtp,
      phoneOtp: dto.phoneOtp,
    });
  }

  @Post('login')
  @ClosedInDemo()
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto.email, dto.password);
  }

  @Post('forgot-password')
  @ClosedInDemo()
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post('reset-password')
  @ClosedInDemo()
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.password);
  }

  @Post('provision')
  @ClosedInDemo()
  @SkipThrottle()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('Admin')
  async provision(@Body() dto: ProvisionUserDto) {
    return this.authService.provisionUser({
      email: dto.email,
      passwordRaw: dto.password,
      fullName: dto.fullName,
      role: dto.role,
      phoneNumber: dto.phoneNumber,
      department: dto.department,
      stationNumber: dto.stationNumber,
    });
  }

  @Get('me')
  @SkipThrottle()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  me(@CurrentUser() user: Record<string, unknown>) {
    return user;
  }
}
