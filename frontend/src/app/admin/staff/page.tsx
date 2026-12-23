import type { Metadata } from "next";
import Staff from "./Staff";

export const metadata: Metadata = { title: "admin staff" };

export default function Page() {
  return <Staff />;
}
