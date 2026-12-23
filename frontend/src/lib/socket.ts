"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { io } from "socket.io-client";
import { API_URL } from "./api";
import { getToken } from "./session";

/** Listens on a socket namespace while `active`. Returns whether it is connected. */
export function useSocket<Event extends string>(
  namespace: "/kitchen" | "/server-lookup",
  active: boolean,
  onEvent: (event: Event | "connect", data: unknown) => void,
): boolean {
  const [connected, setConnected] = useState(false);
  const handle = useEffectEvent(onEvent);

  useEffect(() => {
    if (!active) return;
    const socket = io(API_URL + namespace, { auth: { token: getToken() } });
    socket.on("connect", () => {
      setConnected(true);
      handle("connect", null);
    });
    socket.on("disconnect", () => setConnected(false));
    socket.onAny((event: Event, data: unknown) => handle(event, data));
    return () => {
      socket.disconnect();
    };
  }, [namespace, active]);

  return connected;
}
