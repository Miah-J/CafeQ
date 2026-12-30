"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_URL } from "@/lib/api";
import { useWaking } from "@/lib/awake";
import { useSession, type Role } from "@/lib/session";
import styles from "./DemoNotice.module.css";

/** What a visitor can't know: codes and numbers that work here. */
function Tip({ role, path }: { role?: Role; path: string }) {
  if (role === "Cashier") return <span>Try student number S-0001.</span>;
  if (role === "Admin") return <span>You can change prices and portions.</span>;
  if (role !== "ServingStaff") return null;
  return path === "/kitchen" ? (
    <Link href="/server">Back to the counter</Link>
  ) : (
    <Link href="/kitchen">See codes to try</Link>
  );
}

export default function DemoNotice() {
  const role = useSession()?.user.role;
  const path = usePathname();
  // On every page, so the API starts while a visitor is still reading.
  const waking = useWaking(API_URL);
  return (
    <aside className={styles.notice} aria-label="About this demo">
      <span>
        <b>Demo.</b> Simulated payments, invented people.
      </span>
      <span role="status">{waking && "Waking up. This takes about a minute."}</span>
      <Tip role={role} path={path} />
      {role && path !== "/login" && <Link href="/login">Change role</Link>}
    </aside>
  );
}
