import { BadGatewayException } from '@nestjs/common';

export type ProviderState =
  | { state: 'PENDING' }
  | { state: 'PAID' }
  | { state: 'FAILED'; reason: string };

export interface PaymentRequest {
  phone: string;
  amount: number;
  reference: string;
  /** Goes into the callback address: see callback-key.ts. */
  callbackKey: string;
}

/** The provider said no, so no prompt was sent and no money can arrive. */
export class PaymentRefusedError extends BadGatewayException {}

/** Asks for money and reports what became of it. Also the injection token. */
export abstract class PaymentProvider {
  /**
   * Only a PaymentRefusedError means that nothing was sent. After any other
   * error, such as a timeout, the customer may still get the prompt and pay.
   */
  abstract initiate(
    request: PaymentRequest,
  ): Promise<{ checkoutRequestId: string }>;
  abstract query(checkoutRequestId: string): Promise<ProviderState>;
}
