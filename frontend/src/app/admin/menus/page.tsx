import type { Metadata } from "next";
import Menus from "./Menus";

export const metadata: Metadata = { title: "admin menus" };

export default function Page() {
  return <Menus />;
}
