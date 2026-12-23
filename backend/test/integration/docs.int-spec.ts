import type { OpenAPIObject } from '@nestjs/swagger';
import { Harness, startHarness } from './harness';

type Operation = {
  tags?: string[];
  security?: object[];
  description?: string;
  'x-roles'?: string[];
  parameters?: Array<{ name: string; in: string; required?: boolean }>;
};

const METHODS = ['get', 'post', 'patch', 'delete'] as const;

describe('API docs', () => {
  let h: Harness;
  let operations: Array<
    Operation & { method: (typeof METHODS)[number]; path: string }
  >;

  beforeAll(async () => {
    h = await startHarness();
    const res = await h.get('/docs-json').expect(200);
    const { paths } = res.body as OpenAPIObject;
    operations = Object.entries(paths).flatMap(([path, item]) =>
      METHODS.filter((method) => item[method]).map((method) => ({
        ...(item[method] as Operation),
        method,
        path,
      })),
    );
  });
  afterAll(() => h?.stop());

  const find = (method: string, path: string) =>
    operations.find((o) => o.method === method && o.path === path)!;

  it('shows a page', async () => {
    const res = await h.get('/docs').expect(200);
    expect(res.text).toContain('CafeQ API');
  });

  it('puts every route in a named group', () => {
    expect(operations.length).toBeGreaterThan(40);
    for (const { tags, path } of operations) {
      expect([path, tags?.length]).toEqual([path, 1]);
      expect([path, tags![0]]).not.toEqual([path, 'App']);
    }
  });

  it('names the roles a route is for', () => {
    expect(find('get', '/kitchen/tickets')).toMatchObject({
      'x-roles': ['KitchenStaff', 'Admin', 'ServingStaff'],
      description: expect.stringContaining(
        'KitchenStaff, Admin, ServingStaff',
      ) as string,
    });
    expect(find('get', '/analytics/records')['x-roles']).toEqual(['Admin']);
    expect(find('get', '/auth/me')['x-roles']).toBeUndefined();
  });

  it('shows that the page and its size can be left out', () => {
    const { parameters } = find('get', '/analytics/records');
    expect(parameters?.map(({ name, required }) => [name, required])).toEqual([
      ['page', false],
      ['pageSize', false],
    ]);
  });

  it('marks exactly the routes that need a sign-in', async () => {
    const wrong: string[] = [];
    for (const { method, path, security } of operations) {
      const url = path.replace(/{\w+}/g, 'x');
      const { status } = await h.request(method, url);
      if ((status === 401) !== Boolean(security?.length)) {
        wrong.push(`${method} ${path} answered ${status}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
