import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PaymentProvider,
  PaymentRequest,
  ProviderState,
} from './payment-provider';

const TIMEOUT_MS = 30_000;
const STILL_PROCESSING = '4999';

interface QueryReply {
  ResultCode?: string | number | null;
  ResultDesc?: string;
}

/** Anything short of a clear result stays pending and is asked again. */
export function toProviderState(reply: QueryReply): ProviderState {
  const code = String(reply.ResultCode ?? '').trim();
  const description = reply.ResultDesc ?? '';
  if (code === '0') return { state: 'PAID' };
  if (
    code === '' ||
    code === STILL_PROCESSING ||
    /(being|under) process/i.test(description)
  ) {
    return { state: 'PENDING' };
  }
  return { state: 'FAILED', reason: description || `M-Pesa result ${code}` };
}

@Injectable()
export class DarajaProvider extends PaymentProvider {
  private readonly logger = new Logger(DarajaProvider.name);
  private token?: { value: string; expiresAt: number };

  constructor(private readonly config: ConfigService) {
    super();
  }

  /** Never retried: a repeated request puts a second prompt on the phone. */
  async initiate(
    request: PaymentRequest,
  ): Promise<{ checkoutRequestId: string }> {
    const res = await this.post('/mpesa/stkpush/v1/processrequest', {
      ...this.credentials(),
      TransactionType: 'CustomerPayBillOnline',
      Amount: Math.round(request.amount),
      PartyA: request.phone,
      PartyB: this.setting('shortcode'),
      PhoneNumber: request.phone,
      CallBackURL: this.setting('callbackUrl'),
      AccountReference: request.reference.slice(0, 12),
      TransactionDesc: 'CafeQ',
    });
    const reply = (await res.json().catch(() => ({}))) as {
      CheckoutRequestID?: string;
    };
    if (!res.ok || !reply.CheckoutRequestID) {
      this.logger.error(`STK push refused with status ${res.status}`);
      throw new BadGatewayException('M-Pesa did not accept the request');
    }
    return { checkoutRequestId: reply.CheckoutRequestID };
  }

  async query(checkoutRequestId: string): Promise<ProviderState> {
    const res = await this.post('/mpesa/stkpushquery/v1/query', {
      ...this.credentials(),
      CheckoutRequestID: checkoutRequestId,
    });
    if (!res.ok) return { state: 'PENDING' };
    return toProviderState((await res.json()) as QueryReply);
  }

  private setting(name: string): string {
    return this.config.getOrThrow<string>(`mpesa.${name}`);
  }

  private credentials() {
    const shortcode = this.setting('shortcode');
    const timestamp = nairobiTimestamp(new Date());
    return {
      BusinessShortCode: shortcode,
      Password: Buffer.from(
        `${shortcode}${this.setting('passkey')}${timestamp}`,
      ).toString('base64'),
      Timestamp: timestamp,
    };
  }

  private async post(path: string, body: object): Promise<Response> {
    const token = await this.accessToken();
    return fetch(`${this.setting('baseUrl')}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) {
      return this.token.value;
    }
    const basic = Buffer.from(
      `${this.setting('consumerKey')}:${this.setting('consumerSecret')}`,
    ).toString('base64');
    const res = await fetch(
      `${this.setting('baseUrl')}/oauth/v1/generate?grant_type=client_credentials`,
      {
        headers: { Authorization: `Basic ${basic}`, 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      this.logger.error(`Daraja sign-in failed with status ${res.status}`);
      throw new ServiceUnavailableException('M-Pesa is unavailable');
    }
    const reply = (await res.json()) as {
      access_token: string;
      expires_in: string | number;
    };
    this.token = {
      value: reply.access_token,
      // Renewed a minute early so it cannot expire mid-request.
      expiresAt: Date.now() + (Number(reply.expires_in) - 60) * 1000,
    };
    return reply.access_token;
  }
}

// Safaricom's firewall rejects requests without a browser-like agent.
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** YYYYMMDDHHmmss in East Africa Time, whatever the server's time zone. */
function nairobiTimestamp(now: Date): string {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000)
    .toISOString()
    .replace(/\D/g, '')
    .slice(0, 14);
}
