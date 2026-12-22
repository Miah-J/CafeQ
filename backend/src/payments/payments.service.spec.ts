import { BadRequestException } from '@nestjs/common';
import { PaymentsService } from './payments.service';

// Payments, callbacks and wallets are covered against a real database in
// test/integration.
describe('PaymentsService', () => {
  const formatter = PaymentsService.prototype as unknown as {
    formatPhoneNumber(phone: string): string;
  };

  describe('formatPhoneNumber', () => {
    it('should format 0712345678 to 254712345678', () => {
      const formatted = formatter.formatPhoneNumber('0712345678');
      expect(formatted).toBe('254712345678');
    });

    it('should format 254712345678 directly', () => {
      const formatted = formatter.formatPhoneNumber('254712345678');
      expect(formatted).toBe('254712345678');
    });

    it('should format 712345678 to 254712345678', () => {
      const formatted = formatter.formatPhoneNumber('712345678');
      expect(formatted).toBe('254712345678');
    });

    it('should throw BadRequestException for invalid format', () => {
      expect(() => {
        formatter.formatPhoneNumber('12345');
      }).toThrow(BadRequestException);
    });
  });
});
