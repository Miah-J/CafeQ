/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { Test, TestingModule } from '@nestjs/testing';
import { ReferenceService } from './reference.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ReferenceNumber } from './entities/reference-number.entity';
import { Order } from './entities/order.entity';
import { UsersService } from '../users/users.service';
import { SmsService } from '../auth/sms.service';

describe('ReferenceService', () => {
  let service: ReferenceService;
  let referenceRepoMock: any;
  let orderRepoMock: any;
  let usersServiceMock: any;
  let smsServiceMock: any;

  beforeEach(async () => {
    referenceRepoMock = {
      findOne: jest.fn(),
      save: jest.fn((r) => Promise.resolve({ id: 'ref-id', ...r })),
    };

    orderRepoMock = {
      findOne: jest.fn(),
      save: jest.fn((o) => Promise.resolve(o)),
    };

    usersServiceMock = {
      findById: jest.fn(),
    };

    smsServiceMock = { sendSms: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReferenceService,
        {
          provide: getRepositoryToken(ReferenceNumber),
          useValue: referenceRepoMock,
        },
        { provide: getRepositoryToken(Order), useValue: orderRepoMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: SmsService, useValue: smsServiceMock },
      ],
    }).compile();

    service = module.get<ReferenceService>(ReferenceService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('generateReference', () => {
    it('should return existing reference if already generated', async () => {
      const existingRef = {
        id: 'ref-1',
        orderId: 'order-123',
        referenceCode: 'ABC123',
      };
      referenceRepoMock.findOne.mockResolvedValue(existingRef);

      const res = await service.generateReference('order-123');
      expect(res).toEqual(existingRef);
      expect(referenceRepoMock.save).not.toHaveBeenCalled();
    });

    it('should generate a 6-character alphanumeric reference code if none exists', async () => {
      referenceRepoMock.findOne.mockResolvedValue(null);

      const res = await service.generateReference('order-123');

      expect(res.orderId).toBe('order-123');
      expect(res.referenceCode).toHaveLength(6);
      expect(/^[A-Z0-9]{6}$/.test(res.referenceCode)).toBe(true);
      expect(referenceRepoMock.save).toHaveBeenCalled();
    });

    it('should retry generation up to 10 times on collision', async () => {
      referenceRepoMock.findOne
        .mockResolvedValueOnce(null) // first find for orderId
        .mockResolvedValueOnce({ id: 'collision' }) // first collision check
        .mockResolvedValueOnce({ id: 'collision' }) // second collision check
        .mockResolvedValueOnce(null); // third checks is fine

      const res = await service.generateReference('order-123');
      expect(res.referenceCode).toHaveLength(6);
      expect(referenceRepoMock.save).toHaveBeenCalled();
    });
  });

  describe('sendPaymentConfirmationSms', () => {
    it('should log warning if order not found', async () => {
      orderRepoMock.findOne.mockResolvedValue(null);
      const loggerWarnSpy = jest.spyOn((service as any).logger, 'warn');

      await service.sendPaymentConfirmationSms('order-123', 'REF123');
      expect(loggerWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Order order-123 not found'),
      );
    });

    it('should log warning if user has no phone number', async () => {
      orderRepoMock.findOne.mockResolvedValue({
        id: 'order-123',
        userId: 'user-123',
      });
      usersServiceMock.findById.mockResolvedValue({
        id: 'user-123',
        phoneNumber: null,
      });
      const loggerWarnSpy = jest.spyOn((service as any).logger, 'warn');

      await service.sendPaymentConfirmationSms('order-123', 'REF123');
      expect(loggerWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('has no phone number'),
      );
    });

    it('should text the reference code and total to the student', async () => {
      orderRepoMock.findOne.mockResolvedValue({
        id: 'order-123',
        userId: 'user-123',
        totalAmount: 450.0,
      });
      usersServiceMock.findById.mockResolvedValue({
        id: 'user-123',
        phoneNumber: '0712345678',
      });

      await service.sendPaymentConfirmationSms('order-123', 'REF123');

      expect(smsServiceMock.sendSms).toHaveBeenCalledWith(
        '0712345678',
        expect.stringMatching(/REF123.*KES 450\.00/),
      );
    });

    it('should not fail or log the number when the text is not sent', async () => {
      orderRepoMock.findOne.mockResolvedValue({
        id: 'order-123',
        userId: 'user-123',
        totalAmount: 450.0,
      });
      usersServiceMock.findById.mockResolvedValue({
        id: 'user-123',
        phoneNumber: '0712345678',
      });
      smsServiceMock.sendSms.mockRejectedValue(new Error('no 0712345678'));
      const errorSpy = jest
        .spyOn((service as any).logger, 'error')
        .mockImplementation();

      await service.sendPaymentConfirmationSms('order-123', 'REF123');

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('0712345678');
    });
  });
});
