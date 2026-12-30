"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mayBeAsleep, whenAwake } from "./awake";
import { DEMO } from "./demo";
import { getToken, signOut } from "./session";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export class ApiError extends Error {
  constructor(
    message: string,
    /** Zero when the API could not be reached. */
    readonly status: number,
  ) {
    super(message);
  }
}

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";

async function request(path: string, method: string, body?: unknown): Promise<Response> {
  if (DEMO) await whenAwake(API_URL);
  const token = getToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(API_URL + path, {
      method,
      headers,
      body: isForm ? body : JSON.stringify(body),
    });
  } catch {
    if (DEMO) mayBeAsleep();
    throw new ApiError("We can't reach the cafeteria right now. Check your connection.", 0);
  }
  if (response.ok) return response;

  // A stored token that no longer works. A wrong password has no token.
  if (response.status === 401 && token) signOut();
  if (response.status === 429) {
    throw new ApiError("Too many attempts. Please wait a minute and try again.", 429);
  }
  const details = (await response.json().catch(() => null)) as {
    message?: string | string[];
  } | null;
  throw new ApiError(
    [details?.message ?? "Something went wrong. Please try again."].flat().join(" "),
    response.status,
  );
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await request(path, method, body);
  // The API answers with an empty body when there is no active menu.
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Fetches a file and hands it to the browser as a download. */
export async function download(path: string, filename: string): Promise<void> {
  const response = await request(path, "GET");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Loads a path, and loads it again every few milliseconds if asked to. */
export function useLoad<T>(path: string | null, every?: number) {
  const [state, setState] = useState<{
    path: string | null;
    data?: T;
    error?: string;
    missing?: boolean;
  }>({ path: null });
  const latest = useRef(path);

  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api<T>(path);
      if (latest.current === path) setState({ path, data });
    } catch (error) {
      if (latest.current !== path) return;
      // Data that was already on screen stays there.
      setState((old) => ({
        path,
        data: old.path === path ? old.data : undefined,
        error: messageOf(error),
        missing: error instanceof ApiError && error.status === 404,
      }));
    }
  }, [path]);

  useEffect(() => {
    latest.current = path;
    const first = setTimeout(() => void reload());
    const timer = every ? setInterval(() => void reload(), every) : undefined;
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [path, every, reload]);

  const update = useCallback(
    (change: (data: T) => T) =>
      setState((old) => (old.data === undefined ? old : { ...old, data: change(old.data) })),
    [],
  );

  const current = state.path === path ? state : { path };
  return {
    data: current.data,
    error: current.error,
    /** The API answered that there is no such thing. */
    missing: current.missing ?? false,
    loading: current.data === undefined && !current.error,
    reload,
    update,
  };
}
