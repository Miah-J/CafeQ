import type { Metadata } from "next";
import ResetForm from "./ResetForm";

export const metadata: Metadata = { title: "choose a new password" };

export default function Page() {
  return <ResetForm />;
}
