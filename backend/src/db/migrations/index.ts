import { Baseline1797960000001 } from './0001-baseline';
import { OrderPlacedBy1797960000002 } from './0002-order-placed-by';
import { PaymentSettlement1797960000003 } from './0003-payment-settlement';
import { WalletLedger1797960000004 } from './0004-wallet-ledger';
import { LoyaltyLedger1797960000005 } from './0005-loyalty-ledger';
import { DishSalesStopped1797960000006 } from './0006-dish-sales-stopped';
import { OrderItemsDishIndex1797960000007 } from './0007-order-items-dish-index';

export const migrations = [
  Baseline1797960000001,
  OrderPlacedBy1797960000002,
  PaymentSettlement1797960000003,
  WalletLedger1797960000004,
  LoyaltyLedger1797960000005,
  DishSalesStopped1797960000006,
  OrderItemsDishIndex1797960000007,
];
