import type { Metadata } from "next";
import Analytics from "./Analytics";

export const metadata: Metadata = { title: "admin analytics" };

export default function Page() {
  return <Analytics />;
}
