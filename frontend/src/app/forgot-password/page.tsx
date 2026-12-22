"use client";

import { useState } from "react";
import AuthCard, { inputStyle, labelStyle } from "@/components/AuthCard";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("http://localhost:3001/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.status === 429) {
        throw new Error("Too many attempts. Please wait a minute and try again.");
      }
      if (!res.ok) throw new Error("We could not send the link. Please try again.");
      setMessage("If that address has an account, a link to reset the password is on its way.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Forgot password" error={error} message={message}>
      {!message && (
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div>
            <label htmlFor="emailInput" style={labelStyle}>Email Address</label>
            <input
              id="emailInput"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="e.g. student@strathmore.edu"
              style={inputStyle}
            />
          </div>
          <button type="submit" disabled={loading} className="slide-btn" style={{ width: "100%" }}>
            {loading ? "Sending..." : "Send Reset Link"}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
