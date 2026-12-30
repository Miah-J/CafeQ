import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DEMO } from "@/lib/demo";
import ForgotForm from "./ForgotForm";

export const metadata: Metadata = { title: "forgot password" };

export default function Page() {
  if (DEMO) redirect("/login");
  return <ForgotForm />;
}
