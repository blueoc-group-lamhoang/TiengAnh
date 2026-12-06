import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const REQUEST_TIMEOUT_MS = 15_000;
const TIMEOUT_MESSAGE = "The request timed out.";

export const backend = createBackend();

function createBackend() {
  if (!SUPABASE_URL || SUPABASE_URL === "YOUR_SUPABASE_URL" ||
      !SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY.startsWith("YOUR_")) {
    return { client: null, problem: "Set the Supabase URL and public key in frontend/public/config.js." };
  }

  if (!window.supabase) {
    return { client: null, problem: "The connection service did not load. Check your connection and reload the page." };
  }

  try {
    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global: { fetch: fetchWithTimeout }
    });
    return { client, problem: "" };
  } catch {
    return { client: null, problem: "Check the Supabase URL and public key in frontend/public/config.js, then reload the page." };
  }
}

function fetchWithTimeout(input, options) {
  const parent = options?.signal ?? (input instanceof Request ? input.signal : undefined);
  return fetch(input, { ...options, signal: deadlineSignal(parent) });
}

function deadlineSignal(parent) {
  if (typeof AbortSignal.timeout === "function" && (!parent || typeof AbortSignal.any === "function")) {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    return parent ? AbortSignal.any([parent, timeout]) : timeout;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    parent?.removeEventListener("abort", cancel);
    controller.abort(new DOMException(TIMEOUT_MESSAGE, "TimeoutError"));
  }, REQUEST_TIMEOUT_MS);

  function cancel() {
    clearTimeout(timer);
    controller.abort(parent.reason);
  }

  if (parent?.aborted) cancel();
  else parent?.addEventListener("abort", cancel, { once: true });
  return controller.signal;
}

/**
 * Starts the deadline before the SDK looks up the session or starts its fetch.
 * @template T
 * @param {(signal: AbortSignal) => PromiseLike<T>} operation
 * @param {AbortSignal} [parent] Cancels work when a newer request replaces it.
 * @returns {Promise<T>}
 */
export async function withRequestDeadline(operation, parent) {
  const signal = deadlineSignal(parent);
  if (signal.aborted) throw signal.reason;

  let rejectOnAbort;
  const aborted = new Promise((_, reject) => {
    rejectOnAbort = () => reject(signal.reason);
    signal.addEventListener("abort", rejectOnAbort, { once: true });
  });

  try {
    return await Promise.race([operation(signal), aborted]);
  } finally {
    signal.removeEventListener("abort", rejectOnAbort);
  }
}

/** Messages for limits the database enforces on submissions, keyed by error code. */
export const LIMIT_MESSAGES = {
  53400: "You are submitting too fast. Wait a minute, then try again.",
  54000: "You have used all attempts for this exercise.",
  54001: "Time is up for this exercise, so this answer was not accepted."
};

/** Handles both a fetch TimeoutError and the message returned by the Supabase SDK. */
export function requestTimedOut(error) {
  return error?.name === "TimeoutError" || /TimeoutError|request timed out/i.test(error?.message ?? "");
}
