import type { Metadata } from "next";
import Overview from "./Overview";

export const metadata: Metadata = { title: "admin" };

export default function Page() {
  return <Overview />;
}
