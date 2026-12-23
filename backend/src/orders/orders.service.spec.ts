/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { Test, TestingModule } from '@nestjs/testing';
import { OrdersService } from './orders.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Order } from './entities/order.entity';
import { Dish } from '../menus/entities/dish.entity';
import { MenusService } from '../menus/menus.service';
import { UsersService } from '../users/users.service';
import { PaymentsService } from '../payments/payments.service';
import { DataSource } from 'typeorm';
import { SettlementService } from '../payments/settlement.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LoyaltyService } from '../loyalty/loyalty.service';

describe('OrdersService', () => {
  let service: OrdersService;
  let orderRepoMock: any;
  let dishRepoMock: any;
  let menusServiceMock: any;
  let usersServiceMock: any;
  let settlementMock: any;
  let paymentsServiceMock: any;
  let dataSourceMock: any;
  let afterCommit: jest.Mock;
  let managerMock: any;
  let loyaltyServiceMock: any;

  beforeEach(async () => {
    orderRepoMock = {
      findOne: jest.fn(),
    };
    dishRepoMock = { findBy: jest.fn() };
    menusServiceMock = {
      reservePortions: jest.fn(),
      releasePortions: jest.fn(),
      claimPortions: jest.fn(),
    };
    usersServiceMock = {
      findById: jest.fn(),
      findStudentByNumber: jest.fn(),
    };
    afterCommit = jest.fn();
    settlementMock = {
      confirmOrder: jest
        .fn()
        .mockResolvedValue({ referenceCode: 'ABC123', afterCommit }),
    };
    paymentsServiceMock = {
      triggerStkPush: jest.fn(() =>
        Promise.resolve({ id: 'mpesa-pay-id', status: 'PENDING' }),
      ),
    };

    loyaltyServiceMock = {
      checkRedemptionEligibility: jest.fn().mockResolvedValue(true),
      redeemPoints: jest.fn(),
    };

    managerMock = {
      create: jest.fn((_entity: unknown, fields: object) => fields),
      save: jest.fn(),
      query: jest.fn().mockResolvedValue([{ held: 0 }]),
    };

    dataSourceMock = {
      query: jest.fn().mockResolvedValue([{ held: 0 }]),
      transaction: jest.fn((work: (manager: unknown) => unknown) =>
        work(managerMock),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: orderRepoMock },
        { provide: getRepositoryToken(Dish), useValue: dishRepoMock },
        { provide: DataSource, useValue: dataSourceMock },
        { provide: MenusService, useValue: menusServiceMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: SettlementService, useValue: settlementMock },
        { provide: PaymentsService, useValue: paymentsServiceMock },
        { provide: LoyaltyService, useValue: loyaltyServiceMock },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createOrder', () => {
    it('should place an order successfully and calculate total amount', async () => {
      // Mock finding dishes
      dishRepoMock.findBy.mockResolvedValue([
        { id: 'dish-1', name: 'Pilau', price: 150.0 },
        {
          id: 'dish-2',
          name: 'Beef Stew',
          price: 100.0,
        },
      ]);

      // Mock portion lock success
      menusServiceMock.reservePortions.mockResolvedValue(true);

      // Mock saved order return
      const mockSavedOrder = {
        id: 'order-123',
        userId: 'user-123',
        totalAmount: 400.0, // (150 * 2) + (100 * 1)
        status: 'PENDING',
        items: [],
      };
      managerMock.save.mockResolvedValue(mockSavedOrder);

      const result = await service.createOrder('user-123', {
        items: [
          { dishId: 'dish-1', quantity: 2 },
          { dishId: 'dish-2', quantity: 1 },
        ],
      });

      expect(result.id).toBe('order-123');
      expect(managerMock.create).toHaveBeenCalledWith(
        Order,
        expect.objectContaining({ userId: 'user-123', totalAmount: 400 }),
      );
    });

    it('should release portions and save nothing when a dish has run out', async () => {
      // Mock first dish succeeds, second fails portion check
      dishRepoMock.findBy.mockResolvedValue([
        { id: 'dish-1', name: 'Pilau', price: 150.0 },
        {
          id: 'dish-2',
          name: 'Beef Stew',
          price: 100.0,
        },
      ]);

      menusServiceMock.reservePortions
        .mockResolvedValueOnce(true) // dish-1 succeeds
        .mockRejectedValueOnce(new BadRequestException('Out of stock')); // dish-2 fails

      await expect(
        service.createOrder('user-123', {
          items: [
            { dishId: 'dish-1', quantity: 2 },
            { dishId: 'dish-2', quantity: 8 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      // Verify releasePortions is called back for dish-1
      expect(menusServiceMock.releasePortions).toHaveBeenCalledWith(
        'dish-1',
        2,
      );
      expect(dataSourceMock.transaction).not.toHaveBeenCalled();
    });
  });

  describe('createCashierOrder', () => {
    it('should create a CASH order immediately with CONFIRMED status and reference code', async () => {
      usersServiceMock.findStudentByNumber.mockResolvedValue({
        id: 'student-123',
        fullName: 'John Doe',
        studentNumber: 'STR001',
        phoneNumber: '0712345678',
      });

      dishRepoMock.findBy.mockResolvedValue([
        {
          id: 'dish-1',
          name: 'Pilau',
          price: 200.0,
        },
      ]);
      menusServiceMock.reservePortions.mockResolvedValue(true);

      const mockSavedOrder = {
        id: 'cashier-order-1',
        items: [],
        userId: 'student-123',
        totalAmount: 400.0,
        status: 'CONFIRMED',
      };
      managerMock.save.mockResolvedValue(mockSavedOrder);

      const result = await service.createCashierOrder(
        {
          studentNumber: 'STR001',
          paymentMethod: 'CASH',
          items: [{ dishId: 'dish-1', quantity: 2 }],
        },
        'cashier-1',
      );

      expect(result.paymentStatus).toBe('SUCCESS');
      expect(result.referenceCode).toBe('ABC123');
      expect(afterCommit).toHaveBeenCalledTimes(1);
    });

    it('should create an MPESA order with PENDING status and trigger STK push', async () => {
      usersServiceMock.findStudentByNumber.mockResolvedValue({
        id: 'student-123',
        fullName: 'Jane Doe',
        studentNumber: 'STR002',
        phoneNumber: '0712345678',
      });

      dishRepoMock.findBy.mockResolvedValue([
        {
          id: 'dish-1',
          name: 'Ugali',
          price: 100.0,
        },
      ]);
      menusServiceMock.reservePortions.mockResolvedValue(true);

      const mockSavedOrder = {
        id: 'cashier-order-2',
        items: [],
        userId: 'student-123',
        totalAmount: 100.0,
        status: 'PENDING',
      };
      managerMock.save.mockResolvedValue(mockSavedOrder);

      const result = await service.createCashierOrder(
        {
          studentNumber: 'STR002',
          paymentMethod: 'MPESA',
          items: [{ dishId: 'dish-1', quantity: 1 }],
        },
        'cashier-1',
      );

      expect(result.paymentStatus).toBe('PENDING');
      expect(result.referenceCode).toBeUndefined();
      expect(paymentsServiceMock.triggerStkPush).toHaveBeenCalledWith(
        'cashier-order-2',
        'student-123',
      );
    });

    it('should throw NotFoundException when student number is invalid', async () => {
      usersServiceMock.findStudentByNumber.mockResolvedValue(null);

      await expect(
        service.createCashierOrder(
          {
            studentNumber: 'INVALID',
            paymentMethod: 'CASH',
            items: [{ dishId: 'dish-1', quantity: 1 }],
          },
          'cashier-1',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException for MPESA without student number', async () => {
      await expect(
        service.createCashierOrder(
          {
            paymentMethod: 'MPESA',
            items: [{ dishId: 'dish-1', quantity: 1 }],
          },
          'cashier-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should create anonymous CASH order without student number', async () => {
      dishRepoMock.findBy.mockResolvedValue([
        {
          id: 'dish-1',
          name: 'Chapati',
          price: 50.0,
        },
      ]);
      menusServiceMock.reservePortions.mockResolvedValue(true);

      const mockSavedOrder = {
        id: 'anon-order-1',
        items: [],
        userId: null,
        totalAmount: 150.0,
        status: 'CONFIRMED',
      };
      managerMock.save.mockResolvedValue(mockSavedOrder);

      const result = await service.createCashierOrder(
        {
          paymentMethod: 'CASH',
          items: [{ dishId: 'dish-1', quantity: 3 }],
        },
        'cashier-1',
      );

      expect(result.paymentStatus).toBe('SUCCESS');
      expect(result.referenceCode).toBe('ABC123');
    });
  });
});
