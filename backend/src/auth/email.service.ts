import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, SendMailOptions, Transporter } from 'nodemailer';

@Injectable()
export class EmailService {
  private readonly transport: Transporter;
  private readonly webOrigin: string;
  private readonly isDemo: boolean;

  constructor(config: ConfigService) {
    this.transport = createTransport(config.getOrThrow<string>('smtp.url'));
    this.webOrigin = config.getOrThrow<string>('web.origin');
    this.isDemo = config.getOrThrow<boolean>('demo.enabled');
  }

  /** Simulated texts come through here too, so a demo sends nothing at all. */
  async deliver(message: SendMailOptions): Promise<void> {
    if (this.isDemo) return;
    await this.transport.sendMail({
      from: '"CafeQ" <no-reply@cafeq.com>',
      ...message,
    });
  }

  async sendResetEmail(email: string, token: string): Promise<void> {
    const link = `${this.webOrigin}/reset-password?token=${token}`;
    await this.deliver({
      to: email,
      subject: 'CafeQ password reset',
      text: `To reset your password, open this link: ${link}\nIt expires in 15 minutes.`,
      html: `<p>To reset your password, open this link:</p>
             <p><a href="${link}">${link}</a></p>
             <p>It expires in 15 minutes.</p>`,
    });
  }

  async sendVerificationEmail(email: string, code: string): Promise<void> {
    await this.deliver({
      to: email,
      subject: 'CafeQ email verification code',
      text: `Your CafeQ verification code is ${code}. It expires in 10 minutes.`,
      html: `<p>Your CafeQ verification code is:</p>
             <h2 style="font-size: 24px; letter-spacing: 2px; color: #7A1C1C;">${code}</h2>
             <p>It expires in 10 minutes.</p>`,
    });
  }
}
