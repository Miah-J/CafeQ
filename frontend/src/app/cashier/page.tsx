import type { Metadata } from "next";
import CashierScreen from "./CashierScreen";

export const metadata: Metadata = { title: "cashier" };

export default function Page() {
  return <CashierScreen />;
}
