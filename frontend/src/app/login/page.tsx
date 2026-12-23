import type { Metadata } from "next";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "sign in" };

export default function Page() {
  return <LoginForm />;
}
