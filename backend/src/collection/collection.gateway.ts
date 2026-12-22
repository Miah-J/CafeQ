import {
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Namespace } from 'socket.io';
import { SocketAuthService } from '../auth/socket-auth.service';

@WebSocketGateway({ namespace: '/server-lookup' })
export class CollectionGateway implements OnGatewayInit {
  @WebSocketServer()
  private readonly server: Namespace;

  constructor(private readonly socketAuth: SocketAuthService) {}

  afterInit(namespace: Namespace): void {
    this.socketAuth.protect(namespace, [
      'ServingStaff',
      'KitchenStaff',
      'Admin',
    ]);
  }

  emitItemCollected(orderId: string, orderItemId: string, status: string) {
    this.server.emit('order:item_collected', { orderId, orderItemId, status });
  }

  emitOrderCompleted(orderId: string, status: string) {
    this.server.emit('order:completed', { orderId, status });
  }
}
