import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PublicUser, UsersService } from '../users/users.service';
import { RedisService } from '../db/redis.service';
import { EmailService } from './email.service';
import { SmsService } from './sms.service';

const CODE_TTL_SECONDS = 600;
const MAX_CODE_ATTEMPTS = 5;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly emailService: EmailService,
    private readonly smsService: SmsService,
  ) {}

  async sendOtp(data: {
    email: string;
    phoneNumber: string;
    studentNumber: string;
  }) {
    // 1. Enforce Strathmore email domain
    if (
      !data.email.endsWith('@strathmore.edu') &&
      !data.email.endsWith('.strathmore.edu')
    ) {
      throw new BadRequestException(
        'Only Strathmore University email addresses are allowed.',
      );
    }

    // 2. Check if student or email is already registered
    const existingUser = await this.usersService.findByEmail(data.email);
    if (existingUser) {
      throw new BadRequestException('Email address is already registered.');
    }

    const existingStudent = await this.usersService.findStudentByNumber(
      data.studentNumber,
    );
    if (existingStudent) {
      throw new BadRequestException('Student number is already registered.');
    }

    // 3. Issue the codes and send them
    const emailOtp = await this.issueCode(`email-otp:${data.email}`);
    const phoneOtp = await this.issueCode(`phone-otp:${data.phoneNumber}`);
    try {
      await Promise.all([
        this.emailService.sendVerificationEmail(data.email, emailOtp),
        this.smsService.sendSms(
          data.phoneNumber,
          `Your CafeQ phone verification code is: ${phoneOtp}. It expires in 10 minutes.`,
        ),
      ]);
    } catch (error) {
      this.logger.error(`Could not send codes: ${errorCode(error)}`);
      throw new ServiceUnavailableException(
        'We could not send your codes. Please try again shortly.',
      );
    }

    return { success: true };
  }

  private async issueCode(key: string): Promise<string> {
    const code = crypto.randomInt(100_000, 1_000_000).toString();
    const redis = this.redisService.getClient();
    await redis.set(key, code, 'EX', CODE_TTL_SECONDS);
    await redis.del(`${key}:attempts`);
    return code;
  }

  /** Counts the attempt first, so parallel guesses cannot exceed the limit. */
  private async isCodeValid(key: string, guess: string): Promise<boolean> {
    const redis = this.redisService.getClient();
    const attempts = await redis.incr(`${key}:attempts`);
    if (attempts === 1) {
      await redis.expire(`${key}:attempts`, CODE_TTL_SECONDS);
    }
    if (attempts > MAX_CODE_ATTEMPTS) return false;
    const code = await redis.get(key);
    return code !== null && code === guess;
  }

  async registerStudent(data: {
    email: string;
    passwordRaw: string;
    fullName: string;
    phoneNumber: string;
    studentNumber: string;
    emailOtp: string;
    phoneOtp: string;
  }) {
    // 1. Enforce Strathmore email domain
    if (
      !data.email.endsWith('@strathmore.edu') &&
      !data.email.endsWith('.strathmore.edu')
    ) {
      throw new BadRequestException(
        'Only Strathmore University email addresses are allowed.',
      );
    }

    // 2. Validate OTPs against Redis
    const redis = this.redisService.getClient();

    if (!(await this.isCodeValid(`email-otp:${data.email}`, data.emailOtp))) {
      throw new BadRequestException(
        'Invalid or expired email verification code.',
      );
    }

    if (
      !(await this.isCodeValid(`phone-otp:${data.phoneNumber}`, data.phoneOtp))
    ) {
      throw new BadRequestException(
        'Invalid or expired phone verification code.',
      );
    }

    // 3. Create the user
    const passwordHash = await bcrypt.hash(data.passwordRaw, 10);
    const user = await this.usersService.createUser({
      email: data.email,
      passwordHash,
      role: 'Student',
      fullName: data.fullName,
      phoneNumber: data.phoneNumber,
      studentNumber: data.studentNumber,
    });

    // 4. Clean up OTPs from Redis
    await redis.del(`email-otp:${data.email}`);
    await redis.del(`phone-otp:${data.phoneNumber}`);

    // 5. Auto-login: return jwt token and user info
    const payload = { sub: user.id, email: user.email, role: user.role };
    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        studentNumber: user.studentNumber,
      },
    };
  }

  async provisionUser(data: {
    email: string;
    passwordRaw: string;
    fullName: string;
    role: string;
    phoneNumber?: string;
    department?: string;
    stationNumber?: string;
  }) {
    if (data.role === 'Student') {
      throw new BadRequestException('Use registration endpoint for Students');
    }
    const passwordHash = await bcrypt.hash(data.passwordRaw, 10);
    return this.usersService.createUser({
      email: data.email,
      passwordHash,
      role: data.role,
      fullName: data.fullName,
      phoneNumber: data.phoneNumber,
      department: data.department,
      stationNumber: data.stationNumber,
    });
  }

  async login(email: string, passwordRaw: string) {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isMatch = await bcrypt.compare(passwordRaw, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.startSession(user);
  }

  /** The caller has checked who this is. */
  startSession(user: PublicUser) {
    const payload = { sub: user.id, email: user.email, role: user.role };
    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        studentNumber: user.studentNumber,
        department: user.department,
        stationNumber: user.stationNumber,
      },
    };
  }

  async forgotPassword(email: string) {
    const user = await this.usersService.findByEmail(email);
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      const redis = this.redisService.getClient();
      await redis.set(`reset-token:${token}`, email, 'EX', 900);
      // Not awaited: a slower reply would reveal which emails have accounts.
      this.emailService.sendResetEmail(email, token).catch((error: unknown) => {
        this.logger.error(`Could not send reset email: ${errorCode(error)}`);
      });
    }
    return { message: 'If the email exists, a reset link has been sent.' };
  }

  async resetPassword(token: string, passwordRaw: string) {
    const redis = this.redisService.getClient();
    const email = await redis.get(`reset-token:${token}`);

    if (!email) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const passwordHash = await bcrypt.hash(passwordRaw, 10);
    await this.usersService.updatePassword(user.id, passwordHash);

    await redis.del(`reset-token:${token}`);

    return { message: 'Password reset successfully' };
  }
}

/** Mail errors can quote the address or the message, so only log the code. */
function errorCode(error: unknown): string {
  return (error as { code?: string })?.code ?? 'unknown error';
}
