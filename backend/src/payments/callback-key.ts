import { createHmac, timingSafeEqual } from 'crypto';

/**
 * The secret last part of a payment's callback address. Only the provider is
 * told it, so a callback that uses it belongs to that payment.
 */
export function callbackKeyOf(paymentId: string, secret: string): string {
  const signature = createHmac('sha256', secret)
    .update(`mpesa-callback:${paymentId}`)
    .digest('hex');
  return `${paymentId}.${signature}`;
}

/** The payment a key was made for, or null when it was not made by us. */
export function paymentIdOf(key: string, secret: string): string | null {
  const [paymentId] = key.split('.');
  const expected = Buffer.from(callbackKeyOf(paymentId, secret));
  const given = Buffer.from(key);
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? paymentId
    : null;
}
