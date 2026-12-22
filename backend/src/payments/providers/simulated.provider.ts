import { randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import { PaymentProvider, ProviderState } from './payment-provider';

const APPROVAL_MS = 3000;

/** Approves every payment after 3 seconds. The id carries its start time, so
 * a payment still settles when the API restarts in between. */
@Injectable()
export class SimulatedProvider extends PaymentProvider {
  initiate(): Promise<{ checkoutRequestId: string }> {
    const suffix = randomBytes(6).toString('hex');
    return Promise.resolve({
      checkoutRequestId: `ws_CO_SIM_${Date.now()}_${suffix}`,
    });
  }

  query(checkoutRequestId: string): Promise<ProviderState> {
    const startedAt = /^ws_CO_SIM_(\d+)_/.exec(checkoutRequestId)?.[1];
    if (!startedAt) {
      return Promise.resolve({
        state: 'FAILED',
        reason: 'Not a simulated payment',
      });
    }
    const approved = Date.now() - Number(startedAt) >= APPROVAL_MS;
    return Promise.resolve({ state: approved ? 'PAID' : 'PENDING' });
  }
}
