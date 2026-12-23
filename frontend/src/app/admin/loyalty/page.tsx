import type { Metadata } from "next";
import Loyalty from "./Loyalty";

export const metadata: Metadata = { title: "admin loyalty" };

export default function Page() {
  return <Loyalty />;
}
