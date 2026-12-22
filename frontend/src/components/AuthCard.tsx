import Link from "next/link";

export const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: "10px",
  fontWeight: "700",
  textTransform: "uppercase",
  letterSpacing: "0.15em",
  marginBottom: "8px",
};

export const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "12px 20px",
  border: "1px solid rgba(114, 106, 99, 0.3)",
  borderRadius: "30px",
  fontSize: "13px",
  backgroundColor: "transparent",
  color: "#726a63",
};

/** The card used by the password pages, in the style of the sign-in page. */
export default function AuthCard({
  title,
  error,
  message,
  children,
}: {
  title: string;
  error?: string;
  message?: string;
  children?: React.ReactNode;
}) {
  return (
    <main style={{ backgroundColor: "#f8f7f6", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div style={{ width: "100%", maxWidth: "450px", backgroundColor: "#ffffff", borderRadius: "20px", border: "1px solid rgba(114, 106, 99, 0.15)", padding: "40px", boxShadow: "0 10px 45px rgba(0,0,0,0.03)", fontFamily: "Libre Franklin", color: "#726a63" }}>
        <div style={{ textAlign: "center", marginBottom: "35px" }}>
          <Link href="/" className="logo" style={{ display: "inline-flex", justifyContent: "center" }}>
            CAFÉQ
          </Link>
          <h1 style={{ marginTop: "10px", fontSize: "10px", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.15em", color: "rgba(114, 106, 99, 0.8)" }}>
            {title}
          </h1>
        </div>

        {error && (
          <div role="alert" style={{ marginBottom: "25px", padding: "12px 18px", backgroundColor: "rgba(220, 38, 38, 0.08)", border: "1px solid rgba(220, 38, 38, 0.2)", borderRadius: "10px", color: "#DC2626", fontSize: "12px", fontWeight: "700" }}>
            {error}
          </div>
        )}
        {message && (
          <p role="status" style={{ fontSize: "13px", lineHeight: "1.6", textAlign: "center" }}>
            {message}
          </p>
        )}

        {children}

        <div style={{ marginTop: "30px", textAlign: "center", fontSize: "12px", borderTop: "1px solid rgba(114, 106, 99, 0.15)", paddingTop: "25px" }}>
          <Link href="/login" style={{ color: "#b7786b", fontWeight: "700" }}>
            Back to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
