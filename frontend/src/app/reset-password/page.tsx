import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DEMO } from "@/lib/demo";
import ResetForm from "./ResetForm";

export const metadata: Metadata = { title: "choose a new password" };

export default function Page() {
  if (DEMO) redirect("/login");
  return <ResetForm />;
}
