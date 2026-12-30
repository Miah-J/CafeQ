"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { cart, emptyCart } from "./cart";
import { createStore, useHydrated } from "./store";

export type Role = "Student" | "Cashier" | "ServingStaff" | "KitchenStaff" | "Admin";

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}

export interface Session {
  token: string;
  user: User;
}

const session = createStore<Session | null>("cafeq-session", null);

export const getToken = () => session.get()?.token;

export function signIn(token: string, user: User) {
  session.set({ token, user });
}

export function signOut() {
  cart.set(emptyCart);
  session.set(null);
}

export function homeOf(role: Role): string {
  switch (role) {
    case "Cashier":
      return "/cashier";
    case "ServingStaff":
      return "/server";
    case "KitchenStaff":
      return "/kitchen";
    case "Admin":
      return "/admin";
    default:
      return "/menu";
  }
}

/** The signed-in user, or null. Does not redirect. */
export const useSession = () => session.use();

/**
 * The signed-in user of a page that needs one. Returns null while it sends
 * visitors to the sign-in page, and other roles to their own page.
 */
export function useUser(allowed?: Role[]): User | null {
  const router = useRouter();
  const ready = useHydrated();
  const user = session.use()?.user ?? null;
  const welcome = user !== null && (!allowed || allowed.includes(user.role));

  useEffect(() => {
    if (!ready || welcome) return;
    router.replace(user ? homeOf(user.role) : "/login");
  }, [ready, welcome, user, router]);

  return ready && welcome ? user : null;
}
