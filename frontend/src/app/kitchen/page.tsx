import type { Metadata } from "next";
import KitchenScreen from "./KitchenScreen";

export const metadata: Metadata = { title: "kitchen screen" };

export default function Page() {
  return <KitchenScreen />;
}
