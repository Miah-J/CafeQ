"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AuthCard from "@/components/AuthCard";
import Field from "@/components/Field";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import { homeOf, signIn, type User } from "@/lib/session";

export default function LoginForm() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { accessToken, user } = await api<{ accessToken: string; user: User }>(
        "/auth/login",
        "POST",
        { email, password },
      );
      signIn(accessToken, user);
      router.push(homeOf(user.role));
    });
  };

  return (
    <AuthCard
      title="Sign in"
      error={error}
      links={
        <>
          <Link className="textlink" href="/register">
            Create an account
          </Link>
          <Link className="textlink" href="/forgot-password">
            Forgot your password?
          </Link>
        </>
      }
    >
      <form className="form" onSubmit={submit}>
        <Field
          label="Email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={setEmail}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={setPassword}
        />
        <button type="submit" className="go wide" disabled={busy}>
          {busy ? "Signing in" : "Sign in"}
        </button>
      </form>
    </AuthCard>
  );
}
