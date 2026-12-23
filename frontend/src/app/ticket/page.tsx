import type { Metadata } from "next";
import { Suspense } from "react";
import Loading from "@/components/Loading";
import TicketScreen from "./TicketScreen";

export const metadata: Metadata = { title: "your ticket" };

export default function Page() {
  return (
    <Suspense fallback={<Loading label="Opening your ticket" />}>
      <TicketScreen />
    </Suspense>
  );
}
