"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AuthCard from "@/components/AuthCard";
import Field from "@/components/Field";
import { useAction } from "@/lib/action";
import { api } from "@/lib/api";
import { signIn, type User } from "@/lib/session";

/** The addresses the API accepts. */
const STUDENT_EMAIL = /[@.]strathmore\.edu$/;

export default function RegisterForm() {
  const router = useRouter();
  const { busy, error, setError, run } = useAction();
  const [codesSent, setCodesSent] = useState(false);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [studentNumber, setStudentNumber] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [emailOtp, setEmailOtp] = useState("");
  const [phoneOtp, setPhoneOtp] = useState("");

  const sendCodes = (event: React.FormEvent) => {
    event.preventDefault();
    if (!STUDENT_EMAIL.test(email)) {
      setError("Please use your university email address.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    void run(async () => {
      await api("/auth/register/send-otp", "POST", { email, phoneNumber, studentNumber });
      setCodesSent(true);
    });
  };

  const register = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { accessToken, user } = await api<{ accessToken: string; user: User }>(
        "/auth/register",
        "POST",
        { fullName, email, studentNumber, phoneNumber, password, emailOtp, phoneOtp },
      );
      signIn(accessToken, user);
      router.push("/menu");
    });
  };

  const links = (
    <Link className="textlink" href="/login">
      I already have an account
    </Link>
  );

  if (codesSent) {
    return (
      <AuthCard
        title="Enter your codes"
        intro={`We sent one code to ${email} and another by SMS to ${phoneNumber}.`}
        error={error}
        links={links}
      >
        <form className="form" onSubmit={register}>
          <Field
            label="Code from the email"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            required
            autoFocus
            value={emailOtp}
            onChange={setEmailOtp}
          />
          <Field
            label="Code from the SMS"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={phoneOtp}
            onChange={setPhoneOtp}
          />
          <button type="submit" className="go wide" disabled={busy}>
            {busy ? "Checking" : "Create my account"}
          </button>
          <button
            type="button"
            className="go quiet wide"
            onClick={() => {
              setError("");
              setCodesSent(false);
            }}
          >
            Change my details
          </button>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create an account" error={error} links={links}>
      <form className="form" onSubmit={sendCodes}>
        <Field
          label="Full name"
          autoComplete="name"
          required
          value={fullName}
          onChange={setFullName}
        />
        <Field
          label="University email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={setEmail}
        />
        <Field
          label="Student number"
          autoComplete="off"
          required
          value={studentNumber}
          onChange={setStudentNumber}
        />
        <Field
          label="Phone number"
          hint="For your code by SMS, and for M-Pesa payments."
          type="tel"
          autoComplete="tel"
          placeholder="07XXXXXXXX"
          required
          value={phoneNumber}
          onChange={setPhoneNumber}
        />
        <Field
          label="Password"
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
          {busy ? "Sending codes" : "Send my codes"}
        </button>
      </form>
    </AuthCard>
  );
}
