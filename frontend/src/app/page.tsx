import Image from "next/image";
import Link from "next/link";
import Hero from "@/components/landing/Hero";
import LunchRush from "@/components/landing/LunchRush";
import styles from "@/components/landing/landing.module.css";
import { DEMO } from "@/lib/demo";

const SCREENS = [
  { image: "menu", link: "Choose your lunch", href: "/menu" },
  { image: "order", link: "Check it and pay", href: "/order" },
  { image: "ticket", link: "Follow your code", href: "/ticket" },
];

export default function LandingPage() {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Hero />
      <main id="main">
        <LunchRush />

        <section className={styles.app} aria-labelledby="app-title">
          <h2 id="app-title">Three screens to lunch</h2>
          <p>Pictures of the working app with a sample menu. Sign in to use the real thing.</p>
          <div className={styles.frames}>
            {SCREENS.map(({ image, link, href }) => (
              <div key={image}>
                <Image
                  src={`/screens/${image}.webp`}
                  alt=""
                  width={750}
                  height={1480}
                  sizes="375px"
                />
                <Link href={href}>{link}</Link>
              </div>
            ))}
          </div>
          <div className={styles.kit}>
            <div>
              <h3>And one for the kitchen</h3>
              <p>Big codes, what to cook, and which order has waited longest.</p>
            </div>
            <Link className="go" href="/kitchen">
              Open the kitchen screen
            </Link>
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div>
          <p>CafeQ is built with Next.js, NestJS, PostgreSQL and Redis.</p>
          <p>
            The times and the code at the top are an example. The food photos are free stock photos
            from Pexels and Unsplash.
          </p>
        </div>
        <Link href={DEMO ? "/login" : "/register"}>{DEMO ? "Try the demo" : "Create an account"}</Link>
      </footer>
    </>
  );
}
