"use client";

import { useRouter } from "next/navigation";
import { signOut } from "@/lib/session";

export default function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        signOut();
        router.push("/login");
      }}
    >
      Sign out
    </button>
  );
}
