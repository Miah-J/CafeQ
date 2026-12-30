"use client";

import { useEffect, useState } from "react";

const GIVE_UP = 5 * 60_000;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let awake: Promise<void> | null = null;

async function knock(url: string): Promise<void> {
  const end = Date.now() + GIVE_UP;
  while (Date.now() < end) {
    try {
      const response = await fetch(`${url}/health/live`, {
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      // While it starts, the host may answer with a page of its own.
      if (response.ok && (await response.json()).status === "ok") return;
    } catch {
      // Not there yet.
    }
    await pause(2000);
  }
  awake = null;
  throw new Error("The demo didn't start. Please try again in a few minutes.");
}

/** A free host stops the demo's API when nobody uses it. This waits for it. */
export const whenAwake = (url: string) => (awake ??= knock(url));

/** After a lost request: ask again before the next one. */
export const mayBeAsleep = () => {
  awake = null;
};

/** True once the API has taken more than a moment to answer. */
export function useWaking(url: string): boolean {
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    let here = true;
    const timer = setTimeout(() => setWaking(true), 2000);
    whenAwake(url)
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        if (here) setWaking(false);
      });
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [url]);
  return waking;
}
