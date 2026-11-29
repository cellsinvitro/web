/**
 * Requests to our API. Sign-in lives in HttpOnly cookies that scripts cannot
 * read; changes also carry the anti-forgery (CSRF) token in a header.
 */

export const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "/api";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function toApiError(response: Response) {
  const data = (await response.json().catch(() => null)) as { error?: string; code?: string } | null;
  return new ApiError(data?.error || "Something went wrong. Please try again.", response.status, data?.code);
}

function csrfToken() {
  if (typeof document === "undefined") return null;
  const match = /(?:^|;\s*)csrf_token=([^;]+)/.exec(document.cookie);
  return match ? decodeURIComponent(match[1]!) : null;
}

const isUnsafe = (method: string | undefined) => !["GET", "HEAD", "OPTIONS"].includes((method || "GET").toUpperCase());

async function send(url: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  const token = csrfToken();
  if (token && isUnsafe(init.method)) headers.set("X-CSRF-Token", token);
  return fetch(url, { ...init, headers, credentials: "include" });
}

let refreshing: Promise<boolean> | null = null;

/** Only one renewal runs at a time, however many requests noticed the expiry. */
export function refreshSession() {
  refreshing ??= send(`${API_URL}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * fetch() for the API: renews an expired sign-in and a missing CSRF token once,
 * then returns whatever the server answered.
 */
export async function authFetch(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const response = await send(url, init);
  if (!retry) return response;

  if (response.status === 401 && (await refreshSession())) {
    return authFetch(url, init, false);
  }
  if (response.status === 403) {
    const data = (await response.clone().json().catch(() => null)) as { code?: string } | null;
    if (data?.code === "CSRF") {
      await send(`${API_URL}/auth/csrf`, {});
      return authFetch(url, init, false);
    }
  }
  return response;
}
