import {
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Namespace } from 'socket.io';
import { SocketAuthService } from '../auth/socket-auth.service';

export interface DishUpdate {
  dishId: string;
  prepared: number;
  /** Portions in paid orders. */
  confirmed: number;
  /** Portions still for sale. Unpaid orders hold theirs too. */
  remaining: number;
  soldOut: boolean;
}

@WebSocketGateway({ namespace: '/kitchen' })
export class KitchenGateway implements OnGatewayInit {
  @WebSocketServer()
  private readonly server: Namespace;

  constructor(private readonly socketAuth: SocketAuthService) {}

  /** Open to every signed-in user: the menu page shows live counts. */
  afterInit(namespace: Namespace): void {
    this.socketAuth.protect(namespace);
  }

  emitDishUpdated(update: DishUpdate): void {
    this.server.emit('dish:updated', update);
  }
}
