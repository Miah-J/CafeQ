import { AsyncLocalStorage } from 'async_hooks';

/** Follows a request through everything it calls. Jobs run without one. */
export const requestContext = new AsyncLocalStorage<{ requestId: string }>();
