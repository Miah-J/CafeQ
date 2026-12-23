import type { Metadata } from "next";
import MenuScreen from "./MenuScreen";

export const metadata: Metadata = { title: "today's menu" };

export default function Page() {
  return <MenuScreen />;
}
