import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { IsIn } from 'class-validator';
import { DemoAccountsService, ROLES } from './demo-accounts.service';
import type { DemoRole } from './demo-accounts.service';

export class DemoSignInDto {
  @IsIn(ROLES)
  role: DemoRole;
}

@Controller('demo')
export class DemoController {
  constructor(private readonly accounts: DemoAccountsService) {}

  @Post('sign-in')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  signIn(@Body() { role }: DemoSignInDto) {
    return this.accounts.signIn(role);
  }
}
