import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Namespace, Socket } from 'socket.io';
import { UsersService } from '../users/users.service';

@Injectable()
export class SocketAuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
  ) {}

  /** Refuses connections without a valid token, or from other roles. */
  protect(namespace: Namespace, roles?: string[]): void {
    namespace.use((socket, next) => {
      this.roleOf(socket).then(
        (role) =>
          !roles || roles.includes(role)
            ? next()
            : next(new Error('Forbidden')),
        () => next(new Error('Unauthorized')),
      );
    });
  }

  private async roleOf(socket: Socket): Promise<string> {
    const { token } = socket.handshake.auth as { token?: string };
    const { sub } = await this.jwtService.verifyAsync<{ sub: string }>(
      token ?? '',
    );
    const user = await this.usersService.findById(sub);
    if (!user) throw new Error('User no longer exists');
    return user.role;
  }
}
