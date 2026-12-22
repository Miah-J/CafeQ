import { AddressInfo } from 'net';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import { Harness, startHarness } from './harness';

interface DishUpdate {
  dishId: string;
  prepared: number;
  confirmed: number;
  remaining: number;
  soldOut: boolean;
}

describe('live updates', () => {
  let h: Harness;
  let url: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    h = await startHarness();
    const { port } = h.app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
  });
  afterAll(() => h?.stop());
  beforeEach(() => h.reset());
  afterEach(() => sockets.splice(0).forEach((socket) => socket.disconnect()));

  /** Resolves to "connected", or to the reason the server gave. */
  const join = async (namespace: string, token?: string) => {
    const socket = io(url + namespace, {
      auth: { token },
      forceNew: true,
      reconnection: false,
    });
    sockets.push(socket);
    const result = await new Promise<string>((resolve) => {
      socket.on('connect', () => resolve('connected'));
      socket.on('connect_error', (error) => resolve(error.message));
    });
    return { socket, result };
  };

  const updates = async (token: string) => {
    const { socket } = await join('/kitchen', token);
    const seen: DishUpdate[] = [];
    socket.on('dish:updated', (update: DishUpdate) => seen.push(update));
    return seen;
  };
  const until = async (condition: () => boolean) => {
    for (let i = 0; i < 100 && !condition(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  it.each(['/kitchen', '/server-lookup'])(
    'refuses %s without a valid token',
    async (namespace) => {
      expect((await join(namespace)).result).toBe('Unauthorized');
      expect((await join(namespace, 'nonsense')).result).toBe('Unauthorized');
    },
  );

  it('refuses a token whose user no longer exists', async () => {
    const s = await h.student();
    await h.reset();
    expect((await join('/kitchen', s.token)).result).toBe('Unauthorized');
  });

  it('keeps students out of the server lookup', async () => {
    const s = await h.student();
    expect((await join('/server-lookup', s.token)).result).toBe('Forbidden');
  });

  it('lets each role join what its page needs', async () => {
    const student = await h.student();
    const cashier = await h.staff('Cashier');
    const kitchen = await h.staff('KitchenStaff');
    const server = await h.staff('ServingStaff');
    const joined = await Promise.all([
      join('/kitchen', student.token),
      join('/kitchen', cashier.token),
      join('/kitchen', kitchen.token),
      join('/server-lookup', kitchen.token),
      join('/server-lookup', server.token),
    ]);
    expect(joined.map(({ result }) => result)).toEqual(
      Array(5).fill('connected'),
    );
  });

  it('counts unpaid reservations as taken', async () => {
    const s = await h.student({ balance: 250 });
    const dish = await h.dish({ price: 250, portions: 50 });
    const seen = await updates(s.token);

    const order = await h.order(s.token, dish.id);
    await until(() => seen.length > 0);
    expect(seen.at(-1)).toEqual({
      dishId: dish.id,
      prepared: 50,
      confirmed: 0,
      remaining: 49,
      soldOut: false,
    });

    await h
      .post(
        '/payments/pay',
        { orderId: order.id, method: 'WALLET', useWallet: true },
        s.token,
      )
      .expect(201);
    await until(() => seen.at(-1)?.confirmed === 1);
    expect(seen.at(-1)).toMatchObject({ confirmed: 1, remaining: 49 });
  });

  it('shows the kitchen the live count', async () => {
    const s = await h.student();
    const kitchen = await h.staff('KitchenStaff');
    const dish = await h.dish({ price: 250, portions: 50 });
    await h.order(s.token, dish.id, 3);
    const res = await h.get('/kitchen/dishes', kitchen.token).expect(200);
    expect(res.body).toEqual([
      expect.objectContaining({ confirmedOrderCount: 0, remaining: 47 }),
    ]);
  });

  it('does not reopen a dish from an old menu when it is refunded', async () => {
    const s = await h.student({ balance: 250 });
    const admin = await h.staff('Admin');
    const dish = await h.dish({ price: 250, portions: 50 });
    const order = await h.order(s.token, dish.id);
    await h
      .post(
        '/payments/pay',
        { orderId: order.id, method: 'WALLET', useWallet: true },
        s.token,
      )
      .expect(201);
    const [menu] = await h.db.query<Array<{ id: string }>>(
      'SELECT id FROM menus',
    );
    await h.post(`/menus/${menu.id}/unpublish`, {}, admin.token).expect(201);

    await h.post(`/refund/order/${order.id}`, {}, admin.token).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await h
      .post('/orders', { items: [{ dishId: dish.id, quantity: 1 }] }, s.token)
      .expect(400);
  });

  it('allows only the web app to poll', async () => {
    const res = await request(h.app.getHttpServer())
      .get('/socket.io/?EIO=4&transport=polling')
      .set('Origin', 'https://evil.example')
      .expect(200);
    expect(res.headers['access-control-allow-origin']).toBe(
      process.env.WEB_ORIGIN,
    );
  });
});
