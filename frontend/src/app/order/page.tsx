import type { Metadata } from "next";
import OrderScreen from "./OrderScreen";

export const metadata: Metadata = { title: "your order" };

export default function Page() {
  return <OrderScreen />;
}
