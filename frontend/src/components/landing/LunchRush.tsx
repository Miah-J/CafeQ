"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import styles from "./landing.module.css";

/** Fired by the button at the top of the page. */
export const RUSH_EVENT = "cafeq:rush";

const BOWLS = 50;
const STUDENTS = 300;
const SECONDS = 9;

type Attempt = "none" | "got one" | "too late";

interface Rush {
  phase: "ready" | "open" | "over";
  /** One entry per sold bowl: who has it. */
  sold: Array<"student" | "you">;
  refused: number;
  you: Attempt;
}

const START: Rush = { phase: "ready", sold: [], refused: 0, you: "none" };

/** A bowl is sold only while there is one left; everyone else is refused. */
function order(rush: Rush, buyer: "student" | "you"): Rush {
  const got = rush.sold.length < BOWLS;
  return {
    ...rush,
    sold: got ? [...rush.sold, buyer] : rush.sold,
    refused: got ? rush.refused : rush.refused + 1,
    you: buyer === "you" ? (got ? "got one" : "too late") : rush.you,
  };
}

function summary({ phase, sold, refused, you }: Rush): string {
  if (phase === "ready") return "";
  if (phase === "open") {
    return sold.length < BOWLS
      ? "Ordering is open. Get yours before they run out."
      : "Sold out. Everyone still waiting is told before they pay.";
  }
  const own = {
    none: "",
    "got one": `You got bowl ${sold.indexOf("you") + 1}. `,
    "too late": "You were too late, so you paid nothing. ",
  }[you];
  const crowd = you === "none" ? "300 students" : "300 students and you";
  return `${own}${crowd} tried. ${sold.length} got a bowl, ${refused} were told before paying, and no bowl was sold twice.`;
}

/** Runs in the browser only. It shows the rule the API follows, not real orders. */
export default function LunchRush() {
  const [rush, setRush] = useState(START);
  const frame = useRef(0);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const run = () => {
    cancelAnimationFrame(frame.current);
    setRush({ ...START, phase: "open" });
    const started = performance.now();
    let arrived = 0;
    const tick = (now: number) => {
      const seconds = (now - started) / 1000 - 1;
      // A few at first, then more and more as lunch gets closer.
      const due = Math.min(STUDENTS, Math.floor((Math.max(0, seconds) / SECONDS) ** 2 * STUDENTS));
      const batch = due - arrived;
      arrived = due;
      const over = arrived >= STUDENTS;
      if (batch > 0) {
        setRush((current) => {
          let next = current;
          for (let i = 0; i < batch; i++) next = order(next, "student");
          return over ? { ...next, phase: "over" } : next;
        });
      }
      if (!over) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const open = rush.phase === "open";
  const onRequest = useEffectEvent(() => {
    if (!open) run();
  });
  useEffect(() => {
    const listener = () => onRequest();
    window.addEventListener(RUSH_EVENT, listener);
    return () => window.removeEventListener(RUSH_EVENT, listener);
  }, []);

  const label = {
    ready: "Run the lunch rush",
    open: { none: "Get a bowl", "got one": "You got one", "too late": "Too late" }[rush.you],
    over: "Run it again",
  }[rush.phase];

  return (
    <section className={styles.rush} id="rush" aria-labelledby="rush-title">
      <header>
        <div>
          <h2 id="rush-title">
            300 students.
            <br />
            50 bowls.
          </h2>
          <p>
            Every bowl can be sold only once. When they&apos;re gone, nobody else is charged. Join in
            and try to get one. This is a simulation in your browser.
          </p>
        </div>
        <button
          type="button"
          className="go"
          disabled={open && rush.you !== "none"}
          onClick={open ? () => setRush((current) => order(current, "you")) : run}
        >
          {label}
        </button>
      </header>
      <dl>
        <div>
          <dt>left</dt>
          <dd>{BOWLS - rush.sold.length}</dd>
        </div>
        <div>
          <dt>sold</dt>
          <dd>{rush.sold.length}</dd>
        </div>
        <div>
          <dt>told no</dt>
          <dd>{rush.refused}</dd>
        </div>
      </dl>
      <ul className={styles.bowls} aria-hidden="true">
        {Array.from({ length: BOWLS }, (_, index) => {
          const buyer = rush.sold[index];
          const look = buyer && (buyer === "you" ? `${styles.sold} ${styles.me}` : styles.sold);
          return (
            <li key={index} className={look}>
              <Image src="/photos/harvest.webp" alt="" width={1100} height={1100} sizes="120px" />
              <span>{index + 1}</span>
            </li>
          );
        })}
      </ul>
      <p className={styles.told} role="status">
        {summary(rush)}
      </p>
    </section>
  );
}
