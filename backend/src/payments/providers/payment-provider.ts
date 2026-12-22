export type ProviderState =
  | { state: 'PENDING' }
  | { state: 'PAID' }
  | { state: 'FAILED'; reason: string };

export interface PaymentRequest {
  phone: string;
  amount: number;
  reference: string;
}

/** Asks for money and reports what became of it. Also the injection token. */
export abstract class PaymentProvider {
  abstract initiate(
    request: PaymentRequest,
  ): Promise<{ checkoutRequestId: string }>;
  abstract query(checkoutRequestId: string): Promise<ProviderState>;
}
