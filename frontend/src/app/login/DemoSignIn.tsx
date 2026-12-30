"use client";

import { useRouter } from "next/navigation";
import AuthCard from "@/components/AuthCard";
import { useAction } from "@/lib/action";
import { api, ApiError } from "@/lib/api";
import { DEMO_ROLES } from "@/lib/demo";
import { homeOf, signIn, useSession, type Session } from "@/lib/session";
import { createStore } from "@/lib/store";
import styles from "./demo.module.css";

/** Kept while this tab plays another role, so its order is still there after. */
const student = createStore<Session | null>("cafeq-demo-student", null);

async function returnAsStudent(saved: Session): Promise<boolean> {
  signIn(saved.token, saved.user);
  try {
    await api("/auth/me");
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return false;
    throw error;
  }
}

export default function DemoSignIn() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const current = useSession()?.user.role;

  const enter = (id: string) =>
    void run(async () => {
      const saved = student.get();
      if (id === "student" && saved && (await returnAsStudent(saved))) {
        router.push("/menu");
        return;
      }
      const { accessToken: token, user } = await api<{ accessToken: string; user: Session["user"] }>(
        "/demo/sign-in",
        "POST",
        { role: id },
      );
      signIn(token, user);
      if (user.role === "Student") student.set({ token, user });
      router.push(homeOf(user.role));
    });

  return (
    <AuthCard
      title="Try the demo"
      intro="Choose who to be. There's no password, and you can change role at any time."
      error={error}
      links={
        <p className="hint">
          Order as the student, then find your code in the kitchen and hand it over at the counter.
          Staff screens are shared with other visitors.
        </p>
      }
    >
      <ul className={styles.roles}>
        {DEMO_ROLES.map(({ id, role, name, does }) => (
          <li key={id}>
            <button type="button" disabled={busy} onClick={() => enter(id)}>
              <b>{name}</b>
              <span>{does}</span>
              {role === current && <span className="tag good">You are here</span>}
            </button>
          </li>
        ))}
      </ul>
    </AuthCard>
  );
}
