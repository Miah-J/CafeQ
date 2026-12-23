export interface PaymentStatus {
  status: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
  orderStatus: OrderStatus | null;
  transactionReference: string | null;
  referenceCode: string | null;
}

export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PARTIALLY_COLLECTED"
  | "COLLECTED"
  | "PARTIALLY_REFUNDED"
  | "REFUNDED"
  | "EXPIRED"
  | "FAILED";

/** An order in one of these has been paid for and not refunded. */
export const PAID: OrderStatus[] = ["CONFIRMED", "PARTIALLY_COLLECTED", "COLLECTED"];

export const STATUS_TEXT: Record<OrderStatus, string> = {
  PENDING: "Not paid",
  CONFIRMED: "Paid",
  PARTIALLY_COLLECTED: "Partly collected",
  COLLECTED: "Collected",
  PARTIALLY_REFUNDED: "Partly refunded",
  REFUNDED: "Refunded",
  EXPIRED: "Expired",
  FAILED: "Payment failed",
};

export interface Order {
  id: string;
  status: OrderStatus;
  totalAmount: number | string;
  pointsRedeemed: number;
  createdAt: string;
  items: Array<{
    id: string;
    dishId: string;
    quantity: number;
    unitPrice: number | string;
    status: "PENDING" | "COLLECTED" | "REFUNDED";
  }>;
}

export interface PaymentRecord {
  id: string;
  orderId: string | null;
  kind: "ORDER" | "TOPUP" | "REFUND";
  amount: number;
  method: string;
  status: PaymentStatus["status"];
  transactionReference: string;
  createdAt: string;
  orderCode: string | null;
}

export interface Loyalty {
  pointsBalance: number;
  status: string;
  tier: string;
  nextTier: string;
  /** From 0 to 1. */
  progressToNextTier: number;
  redemptionThreshold: number;
  isEligible: boolean;
}

/** After this many milliseconds a page says that M-Pesa is slow to answer. */
export const PATIENCE = 60_000;
