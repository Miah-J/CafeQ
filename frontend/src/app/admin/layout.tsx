"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Loading from "@/components/Loading";
import SignOutButton from "@/components/SignOutButton";
import TopBar from "@/components/TopBar";
import { useUser, type Role } from "@/lib/session";
import styles from "./admin.module.css";

const ALLOWED: Role[] = ["Admin"];

const PAGES = [
  ["/admin", "Overview"],
  ["/admin/menus", "Menus"],
  ["/admin/orders", "Orders"],
  ["/admin/analytics", "Analytics"],
  ["/admin/loyalty", "Loyalty"],
  ["/admin/staff", "Staff"],
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = useUser(ALLOWED);
  const path = usePathname();
  if (!user) return <Loading label="Opening the admin pages" />;
  return (
    <>
      <TopBar full>
        <SignOutButton />
      </TopBar>
      <nav className={`chips ${styles.tabs}`} aria-label="Admin">
        {PAGES.map(([href, name]) => (
          <Link
            key={href}
            className="chip"
            href={href}
            aria-current={path === href ? "page" : undefined}
          >
            {name}
          </Link>
        ))}
      </nav>
      <main className={styles.page}>{children}</main>
    </>
  );
}
