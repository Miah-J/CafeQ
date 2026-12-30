"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import CollectionCode from "@/components/CollectionCode";
import { DEMO } from "@/lib/demo";
import { homeOf, useSession } from "@/lib/session";
import { RUSH_EVENT } from "./LunchRush";
import styles from "./landing.module.css";

const STEPS = [
  { time: "11:50", label: "Order and pay", photo: "harvest-0" },
  { time: "12:25", label: "Cooking starts", photo: "harvest-1" },
  { time: "12:35", label: "Nearly there", photo: "harvest-2" },
  { time: "12:40", label: "Pick it up", photo: "harvest" },
];

/** The bowl fills while the timeline plays once. A click takes over. */
export default function Hero() {
  const [step, setStep] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const user = useSession()?.user;

  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    timers.current = still
      ? [setTimeout(setStep, 0, 3)]
      : [1, 2, 3].map((next) => setTimeout(setStep, 500 + next * 900, next));
    return () => timers.current.forEach(clearTimeout);
  }, []);

  const choose = (next: number) => {
    timers.current.forEach(clearTimeout);
    setStep(next);
  };

  return (
    <header className={styles.hero}>
      <div className={styles.top}>
        <Link className="mark" href="/">
          CafeQ
        </Link>
        <nav aria-label="Main">
          <Link href="/menu">Menu</Link>
          {user ? (
            <Link href={user.role === "Student" ? "/ticket" : homeOf(user.role)}>
              {user.role === "Student" ? "Your ticket" : "Your screen"}
            </Link>
          ) : (
            <Link href="/login">{DEMO ? "Try the demo" : "Sign in"}</Link>
          )}
        </nav>
      </div>
      <div className={styles.plate}>
        {STEPS.map(({ photo }, index) => (
          <Image
            key={photo}
            src={`/photos/${photo}.webp`}
            alt=""
            width={1100}
            height={1100}
            sizes="(max-width: 760px) 118vw, 66vw"
            loading="eager"
            fetchPriority={index === 0 ? "high" : "auto"}
            className={index <= step ? styles.on : undefined}
          />
        ))}
      </div>
      <div className={styles.say}>
        <h1>
          Order at 11:50.
          <br />
          Eat at 12:40.
        </h1>
        <p>Choose lunch from class, pay on your phone, and walk straight past the queue.</p>
        <div>
          <Link className="go" href="/menu">
            See the menu
          </Link>
          <a
            className="go alt"
            href="#rush"
            onClick={() => window.dispatchEvent(new Event(RUSH_EVENT))}
          >
            Run the lunch rush
          </a>
        </div>
      </div>
      <div className={step === 3 ? `${styles.num} ${styles.on}` : styles.num} aria-hidden={step !== 3}>
        Your code
        <CollectionCode code="K7M4QX" />
      </div>
      <ol className={styles.line} aria-label="How your order goes">
        {STEPS.map(({ time, label }, index) => (
          <li key={time}>
            <button
              type="button"
              aria-current={index === step ? "step" : undefined}
              onClick={() => choose(index)}
            >
              <b>{time}</b>
              {label}
            </button>
          </li>
        ))}
      </ol>
    </header>
  );
}
