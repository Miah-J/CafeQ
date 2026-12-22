/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { JwtService } from '@nestjs/jwt';
import { RedisService } from '../db/redis.service';
import { EmailService } from './email.service';
import { SmsService } from './sms.service';
import {
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let usersServiceMock: any;
  let jwtServiceMock: any;
  let redisServiceMock: any;
  let emailServiceMock: any;
  let smsServiceMock: any;
  let redisClientMock: any;

  beforeEach(async () => {
    usersServiceMock = {
      createUser: jest.fn(),
      findByEmail: jest.fn(),
      findStudentByNumber: jest.fn(),
      updatePassword: jest.fn(),
    };

    jwtServiceMock = {
      sign: jest.fn().mockReturnValue('mock-jwt-token'),
    };

    redisClientMock = {
      set: jest.fn(),
      get: jest.fn(),
      del: jest.fn(),
      incr: jest.fn().mockResolvedValue(1),
      expire: jest.fn(),
    };

    redisServiceMock = {
      getClient: jest.fn().mockReturnValue(redisClientMock),
    };

    emailServiceMock = {
      sendResetEmail: jest.fn().mockResolvedValue(undefined),
      sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
    };

    smsServiceMock = {
      sendSms: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersServiceMock },
        { provide: JwtService, useValue: jwtServiceMock },
        { provide: RedisService, useValue: redisServiceMock },
        { provide: EmailService, useValue: emailServiceMock },
        { provide: SmsService, useValue: smsServiceMock },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('sendOtp', () => {
    it('should send verification OTP codes and store in Redis', async () => {
      usersServiceMock.findByEmail.mockResolvedValue(null);
      usersServiceMock.findStudentByNumber.mockResolvedValue(null);

      const result = await service.sendOtp({
        email: 'newstudent@strathmore.edu',
        phoneNumber: '0722222222',
        studentNumber: 'SU-88888',
      });

      expect(redisClientMock.set).toHaveBeenCalledTimes(2);
      expect(emailServiceMock.sendVerificationEmail).toHaveBeenCalled();
      expect(smsServiceMock.sendSms).toHaveBeenCalled();
      expect(result).toEqual({ success: true });
    });

    it('should say so when the codes could not be sent', async () => {
      usersServiceMock.findByEmail.mockResolvedValue(null);
      usersServiceMock.findStudentByNumber.mockResolvedValue(null);
      emailServiceMock.sendVerificationEmail.mockRejectedValue(
        new Error('connection refused'),
      );

      await expect(
        service.sendOtp({
          email: 'newstudent@strathmore.edu',
          phoneNumber: '0722222222',
          studentNumber: 'SU-88888',
        }),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('should reject registration if student email is not Strathmore domain', async () => {
      await expect(
        service.sendOtp({
          email: 'student@gmail.com',
          phoneNumber: '0722222222',
          studentNumber: 'SU-88888',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('registerStudent', () => {
    it('should register a student successfully', async () => {
      redisClientMock.get
        .mockResolvedValueOnce('123456') // email OTP
        .mockResolvedValueOnce('654321'); // phone OTP

      usersServiceMock.createUser.mockResolvedValue({
        id: 'uuid-123',
        email: 'student@strathmore.edu',
        role: 'Student',
        fullName: 'Jane Student',
        phoneNumber: '0711111111',
        studentNumber: 'SU-99999',
      });

      const result = await service.registerStudent({
        email: 'student@strathmore.edu',
        passwordRaw: 'password123',
        fullName: 'Jane Student',
        phoneNumber: '0711111111',
        studentNumber: 'SU-99999',
        emailOtp: '123456',
        phoneOtp: '654321',
      });

      expect(usersServiceMock.createUser).toHaveBeenCalled();
      expect(result.accessToken).toBe('mock-jwt-token');
      expect(result.user.role).toBe('Student');
    });

    it('should throw BadRequestException if OTP code is mismatched', async () => {
      redisClientMock.get
        .mockResolvedValueOnce('123456') // email OTP
        .mockResolvedValueOnce('654321'); // phone OTP

      await expect(
        service.registerStudent({
          email: 'student@strathmore.edu',
          passwordRaw: 'password123',
          fullName: 'Jane Student',
          phoneNumber: '0711111111',
          studentNumber: 'SU-99999',
          emailOtp: '123456',
          phoneOtp: 'wrong_otp',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('login', () => {
    it('should login successfully with valid credentials', async () => {
      const passwordHash = await bcrypt.hash('secret123', 10);
      usersServiceMock.findByEmail.mockResolvedValue({
        id: 'uuid-123',
        email: 'student@strathmore.edu',
        passwordHash,
        role: 'Student',
        fullName: 'Jane Student',
      });

      const result = await service.login('student@strathmore.edu', 'secret123');

      expect(result.accessToken).toBe('mock-jwt-token');
      expect(result.user.role).toBe('Student');
    });

    it('should throw UnauthorizedException with invalid password', async () => {
      const passwordHash = await bcrypt.hash('secret123', 10);
      usersServiceMock.findByEmail.mockResolvedValue({
        id: 'uuid-123',
        email: 'student@strathmore.edu',
        passwordHash,
        role: 'Student',
      });

      await expect(
        service.login('student@strathmore.edu', 'wrong_password'),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('forgotPassword', () => {
    it('should store reset token in Redis and send email', async () => {
      usersServiceMock.findByEmail.mockResolvedValue({
        id: 'uuid-123',
        email: 'student@strathmore.edu',
      });

      const result = await service.forgotPassword('student@strathmore.edu');

      expect(redisClientMock.set).toHaveBeenCalled();
      expect(emailServiceMock.sendResetEmail).toHaveBeenCalled();
      expect(result).toEqual({
        message: 'If the email exists, a reset link has been sent.',
      });
    });

    it('should answer the same when the email cannot be sent', async () => {
      usersServiceMock.findByEmail.mockResolvedValue({ id: 'uuid-123' });
      emailServiceMock.sendResetEmail.mockRejectedValue(
        new Error('connection refused'),
      );

      await expect(
        service.forgotPassword('student@strathmore.edu'),
      ).resolves.toEqual({
        message: 'If the email exists, a reset link has been sent.',
      });
    });
  });

  describe('resetPassword', () => {
    it('should reset password with valid token', async () => {
      redisClientMock.get.mockResolvedValue('student@strathmore.edu');
      usersServiceMock.findByEmail.mockResolvedValue({
        id: 'uuid-123',
        email: 'student@strathmore.edu',
      });

      const result = await service.resetPassword(
        'valid_token',
        'new_password123',
      );

      expect(usersServiceMock.updatePassword).toHaveBeenCalled();
      expect(redisClientMock.del).toHaveBeenCalledWith(
        'reset-token:valid_token',
      );
      expect(result.message).toBe('Password reset successfully');
    });

    it('should throw BadRequestException with invalid token', async () => {
      redisClientMock.get.mockResolvedValue(null);

      await expect(
        service.resetPassword('invalid_token', 'new_password123'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
