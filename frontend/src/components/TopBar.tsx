import Link from "next/link";

/** The CafeQ name on the left, and a page's own links on the right. */
export default function TopBar({
  full,
  children,
}: {
  full?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <header className={full ? "topbar full" : "topbar"}>
      <Link className="mark" href="/">
        CafeQ
      </Link>
      {children && <nav aria-label="Main">{children}</nav>}
    </header>
  );
}
