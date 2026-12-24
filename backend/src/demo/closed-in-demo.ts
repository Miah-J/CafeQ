import {
  CanActivate,
  ForbiddenException,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
class ClosedInDemoGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(): boolean {
    if (!this.config.getOrThrow<boolean>('demo.enabled')) return true;
    throw new ForbiddenException('This is switched off in the demo.');
  }
}

/**
 * For routes that take personal details, files or free text, or that would
 * spoil the shared demo for everyone else.
 */
export const ClosedInDemo = () => UseGuards(ClosedInDemoGuard);
