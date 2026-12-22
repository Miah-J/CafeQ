import { ConfigService } from '@nestjs/config';
import { EmailService } from './email.service';
import { SmsService } from './sms.service';

describe('SmsService', () => {
  const deliver = jest.fn();
  const fetchMock = jest.fn();
  const settings = (mode: string) => ({
    'sms.mode': mode,
    'sms.apiKey': 'test-key',
    'sms.senderId': 'CafeQ',
    'sms.baseUrl': 'https://sms.test/api/v1',
    'sms.sandbox': true,
    'sms.messageType': 'transactional',
  });
  const build = (mode: string) => {
    const values: Record<string, unknown> = settings(mode);
    const get = (key: string) => values[key];
    return new SmsService(
      { get, getOrThrow: get } as unknown as ConfigService,
      { deliver } as unknown as EmailService,
    );
  };
  const realFetch = global.fetch;

  beforeEach(() => {
    jest.resetAllMocks();
    global.fetch = fetchMock;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it.each(['0712345678', '254712345678', '712345678', '+254 712 345 678'])(
    'sends to %s in international format',
    async (phone) => {
      await build('simulate').sendSms(phone, 'hello');
      expect(deliver).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: 'SMS to +254712345678',
          text: 'hello',
        }),
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('uses the gateway in live mode', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    });
    await build('live').sendSms('0712345678', 'hello');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://sms.test/api/v1/sms/send',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-key',
          'X-Sandbox-Mode': 'true',
        }) as unknown,
        body: expect.stringContaining('"recipient":"+254712345678"') as unknown,
      }),
    );
    expect(deliver).not.toHaveBeenCalled();
  });

  it('reports a rejected message without repeating it', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 502 });
    await expect(
      build('live').sendSms('0712345678', 'code 123456'),
    ).rejects.toThrow('SMS gateway returned status 502');
  });
});
