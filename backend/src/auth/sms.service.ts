import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailService } from './email.service';

/** Never logs numbers or message text: they include verification codes. */
@Injectable()
export class SmsService {
  constructor(
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
  ) {}

  /** Rejects when the message could not be handed over. */
  async sendSms(to: string, message: string): Promise<void> {
    const phone = this.formatPhone(to);
    if (this.configService.get<string>('sms.mode') !== 'live') {
      // Local development reads texts in the same inbox as emails.
      await this.emailService.deliver({
        to: `${phone.slice(1)}@sms.cafeq.test`,
        subject: `SMS to ${phone}`,
        text: message,
      });
      return;
    }
    await this.sendThroughGateway(phone, message);
  }

  private formatPhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.startsWith('0')) return `+254${digits.slice(1)}`;
    if (digits.length === 9) return `+254${digits}`;
    return `+${digits}`;
  }

  private async sendThroughGateway(
    recipient: string,
    message: string,
  ): Promise<void> {
    const apiKey = this.configService.getOrThrow<string>('sms.apiKey');
    const baseUrl = this.configService.getOrThrow<string>('sms.baseUrl');
    const sandbox =
      this.configService.get<boolean>('sms.sandbox') ||
      apiKey.startsWith('sandbox_');

    const res = await fetch(`${baseUrl}/sms/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(sandbox && { 'X-Sandbox-Mode': 'true' }),
      },
      body: JSON.stringify({
        sender_id: this.configService.get<string>('sms.senderId'),
        recipient,
        message,
        message_type: this.configService.get<string>('sms.messageType'),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`SMS gateway returned status ${res.status}`);
    }
    const data = (await res.json()) as { success?: boolean };
    if (data.success === false) {
      throw new Error('SMS gateway rejected the message');
    }
  }
}
