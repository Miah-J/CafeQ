import type { Metadata } from "next";
import Orders from "./Orders";

export const metadata: Metadata = { title: "admin orders" };

export default function Page() {
  return <Orders />;
}
