"use client";

import Link from "next/link";
import { useState } from "react";
import AuthCard from "@/components/AuthCard";
import Field from "@/components/Field";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";

export default function ForgotForm() {
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/auth/forgot-password", "POST", { email });
      setSent(true);
    });
  };

  return (
    <AuthCard
      title="Forgot your password?"
      intro={sent ? undefined : "We'll email you a link to choose a new one."}
      error={error}
      message={
        sent
          ? "If that address has an account, a link to reset the password is on its way."
          : undefined
      }
      links={
        <Link className="textlink" href="/login">
          Back to sign in
        </Link>
      }
    >
      {!sent && (
        <form className="form" onSubmit={submit}>
          <Field
            label="Email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={setEmail}
          />
          <button type="submit" className="go wide" disabled={busy}>
            {busy ? "Sending" : "Send the link"}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
