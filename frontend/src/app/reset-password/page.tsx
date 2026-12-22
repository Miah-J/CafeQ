"use client";

import { useState } from "react";
import AuthCard, { inputStyle, labelStyle } from "@/components/AuthCard";

export default function ResetPassword() {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setError("This link is incomplete. Please open it from the email again.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("http://localhost:3001/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error([data.message].flat().join(" ") || "Could not reset the password.");
      }
      setMessage("Your password has been changed. You can sign in with it now.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Choose a new password" error={error} message={message}>
      {!message && (
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div>
            <label htmlFor="passwordInput" style={labelStyle}>New Password</label>
            <input
              id="passwordInput"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="confirmationInput" style={labelStyle}>Repeat Password</label>
            <input
              id="confirmationInput"
              type="password"
              required
              autoComplete="new-password"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              style={inputStyle}
            />
          </div>
          <button type="submit" disabled={loading} className="slide-btn" style={{ width: "100%" }}>
            {loading ? "Saving..." : "Change Password"}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
