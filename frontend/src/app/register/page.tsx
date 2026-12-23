import type { Metadata } from "next";
import RegisterForm from "./RegisterForm";

export const metadata: Metadata = { title: "create an account" };

export default function Page() {
  return <RegisterForm />;
}
