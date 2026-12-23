import Image from "next/image";
import styles from "./AuthCard.module.css";
import TopBar from "./TopBar";

/** The page around signing in, creating an account and changing a password. */
export default function AuthCard({
  title,
  intro,
  error,
  message,
  links,
  children,
}: {
  title: string;
  intro?: string;
  error?: string;
  message?: string;
  links: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.page}>
      <Image
        className={styles.bowl}
        src="/photos/harvest.webp"
        alt=""
        loading="eager"
        width={1100}
        height={1100}
        sizes="(max-width: 899px) 1px, 62vw"
      />
      <TopBar />
      <main className={styles.main}>
        <div className={styles.card}>
          <div>
            <h1>{title}</h1>
            {intro && <p className="mt-2">{intro}</p>}
          </div>
          {error && (
            <p className="notice bad" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="notice good" role="status">
              {message}
            </p>
          )}
          {children}
          <div className={styles.links}>{links}</div>
        </div>
      </main>
    </div>
  );
}
