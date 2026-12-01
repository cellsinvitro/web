import { NextRequest, NextResponse } from "next/server";

const PRODUCTION_API_ORIGIN = "https://cellsinvitro.onrender.com";

function getApiOrigin() {
  if (process.env.API_ORIGIN) return process.env.API_ORIGIN.replace(/\/$/, "");
  if (process.env.VERCEL) return PRODUCTION_API_ORIGIN;
  return "http://localhost:3000";
}

function originOf(value: string | undefined) {
  try {
    return value ? new URL(value).origin : "";
  } catch {
    return "";
  }
}

/**
 * Content Security Policy. Only scripts carrying this request's nonce (and the
 * scripts those load, such as the payment window) may run, so injected markup
 * cannot execute code. See node_modules/next/dist/docs (content-security-policy).
 */
function contentSecurityPolicy(nonce: string, secure: boolean) {
  const isDev = process.env.NODE_ENV === "development";
  const api = originOf(getApiOrigin());
  // Large course files are uploaded straight to the API server.
  const uploads = originOf(process.env.NEXT_PUBLIC_UPLOAD_API_URL) || PRODUCTION_API_ORIGIN;

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])],
    // React style attributes need inline styles.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:", api],
    "media-src": ["'self'", "blob:", "https://res.cloudinary.com", api],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'", api, uploads,
      "https://api.cloudinary.com", "https://formspree.io", "https://*.razorpay.com",
      "https://challenges.cloudflare.com", ...(isDev ? ["ws:"] : []),
    ],
    "frame-src": ["'self'", "blob:", "https://*.razorpay.com", "https://challenges.cloudflare.com"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", "https://formspree.io", "https://*.razorpay.com"],
    "frame-ancestors": ["'self'"],
  };

  const policy = Object.entries(directives)
    .map(([name, values]) => `${name} ${[...new Set(values.filter(Boolean))].join(" ")}`)
    .join("; ");
  return secure ? `${policy}; upgrade-insecure-requests` : policy;
}

/**
 * Keep signed-out visitors and non-admins from loading admin pages at all.
 * Every admin API call is still authorised by the server; this is an extra layer.
 * Returns a redirect, or null to let the page load.
 */
async function guardAdmin(request: NextRequest) {
  const accessToken = request.cookies.get("access_token")?.value;
  const toLogin = () => {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = new URLSearchParams({ redirect: request.nextUrl.pathname }).toString();
    return NextResponse.redirect(url);
  };

  // An expired access cookie is renewed by the page itself using the refresh cookie.
  const signInAgain = () => (request.cookies.has("refresh_token") ? null : toLogin());

  if (!accessToken) return signInAgain();

  try {
    const response = await fetch(new URL("/auth/me", `${getApiOrigin()}/`), {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (response.status === 401) return signInAgain();
    if (response.ok) {
      const data = (await response.json()) as { user?: { role?: string } };
      if (data.user?.role !== "ADMIN") return NextResponse.redirect(new URL("/", request.url));
    }
  } catch {
    // API unreachable: the page loads but cannot show any admin data.
  }
  return null;
}

/** The maintenance page to show instead, or null if the path is available. */
async function maintenanceTarget(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const checkUrl = new URL("/maintenance/check", `${getApiOrigin()}/`);
  checkUrl.searchParams.set("scope", "WEB_PATH");
  checkUrl.searchParams.set("path", pathname);

  // Use a short timeout so a slow or cold-starting API server never blocks the
  // Vercel function for its full 300 s limit and causes a 504.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);

  try {
    const headers = new Headers();
    const cookie = request.headers.get("cookie");
    const authorization = request.headers.get("authorization");
    if (cookie) headers.set("cookie", cookie);
    if (authorization) headers.set("authorization", authorization);
    const response = await fetch(checkUrl, {
      headers,
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.ok) {
      const data = (await response.json()) as { blocked?: boolean; message?: string };
      if (data.blocked) {
        const maintenanceUrl = request.nextUrl.clone();
        maintenanceUrl.pathname = "/maintenance";
        maintenanceUrl.search = new URLSearchParams({ message: data.message || "", path: pathname }).toString();
        return maintenanceUrl;
      }
    }
  } catch {
    // A maintenance check must not make the website unavailable when the API is
    // unreachable or when the request times out (e.g. Render cold-start).
  } finally {
    clearTimeout(timeoutId);
  }
  return null;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const secure =
    request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:";
  const policy = contentSecurityPolicy(nonce, secure);

  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  if (isAdminPath) {
    const redirect = await guardAdmin(request);
    if (redirect) return redirect;
  }
  const rewrite =
    isAdminPath || pathname.startsWith("/maintenance") ? null : await maintenanceTarget(request);

  // Next.js reads the nonce from this request header and puts it on its scripts.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);

  const response = rewrite
    ? NextResponse.rewrite(rewrite, { request: { headers } })
    : NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|images|videos|fonts).*)"],
};
