"use client";

import Link from "next/link";
import { useState } from "react";
import AuthCard from "@/components/AuthCard";
import Field from "@/components/Field";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";

export default function ResetForm() {
  const { busy, error, setError, run } = useAction();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [changed, setChanged] = useState(false);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setError("This link is incomplete. Please open it from the email again.");
      return;
    }
    void run(async () => {
      await api("/auth/reset-password", "POST", { token, password });
      setChanged(true);
    });
  };

  return (
    <AuthCard
      title="Choose a new password"
      error={error}
      message={
        changed ? "Your password has been changed. You can sign in with it now." : undefined
      }
      links={
        <Link className="textlink" href="/login">
          Back to sign in
        </Link>
      }
    >
      {!changed && (
        <form className="form" onSubmit={submit}>
          <Field
            label="New password"
            hint="At least 6 characters."
            type="password"
            autoComplete="new-password"
            minLength={6}
            required
            value={password}
            onChange={setPassword}
          />
          <Field
            label="Repeat the password"
            type="password"
            autoComplete="new-password"
            required
            value={confirmation}
            onChange={setConfirmation}
          />
          <button type="submit" className="go wide" disabled={busy}>
            {busy ? "Saving" : "Change my password"}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
