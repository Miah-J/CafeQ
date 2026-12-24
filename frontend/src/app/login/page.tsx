import type { Metadata } from "next";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "sign in" };

export default async function Page() {
  // Spelled out here, so that a normal build leaves this screen out.
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") {
    const { default: DemoSignIn } = await import("./DemoSignIn");
    return <DemoSignIn />;
  }
  return <LoginForm />;
}
