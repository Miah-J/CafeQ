import type { Metadata } from "next";
import ServerScreen from "./ServerScreen";

export const metadata: Metadata = { title: "hand over orders" };

export default function Page() {
  return <ServerScreen />;
}
