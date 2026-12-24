import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DEMO } from "@/lib/demo";
import RegisterForm from "./RegisterForm";

export const metadata: Metadata = { title: "create an account" };

export default function Page() {
  if (DEMO) redirect("/login");
  return <RegisterForm />;
}
