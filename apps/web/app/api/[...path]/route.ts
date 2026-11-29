import { NextRequest, NextResponse } from "next/server";

const PRODUCTION_API_ORIGIN = "https://cellsinvitro.onrender.com";

function getApiOrigin() {
  if (process.env.API_ORIGIN) {
    return process.env.API_ORIGIN.replace(/\/$/, "");
  }
  if (process.env.VERCEL) {
    return PRODUCTION_API_ORIGIN;
  }
  return "http://localhost:3000";
}

export const dynamic = "force-dynamic";

/**
 * Build the upstream address by changing only the path of the API origin. A
 * request such as /api/http:/attacker.example must never choose another host,
 * because the caller's cookies are forwarded with it.
 */
function upstreamUrl(request: NextRequest) {
  const url = new URL(getApiOrigin());
  const suffix = request.nextUrl.pathname.replace(/^\/api(?=\/|$)/, "");
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/${suffix.replace(/^\/+/, "")}`;
  url.search = request.nextUrl.search;
  return url;
}

/** Changes may only be requested by pages served from this site. */
function isCrossSiteWrite(request: NextRequest) {
  if (request.method === "GET" || request.method === "HEAD") return false;
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

async function proxy(request: NextRequest) {
  if (isCrossSiteWrite(request)) {
    return NextResponse.json({ error: "Cross-site requests are not allowed." }, { status: 403 });
  }
  const url = upstreamUrl(request);

  const headers = new Headers();
  const cookie = request.headers.get("cookie");
  if (cookie) {
    headers.set("cookie", cookie);
  }
  // Forward the Authorization header so Bearer tokens from localStorage reach the server
  const authorization = request.headers.get("authorization");
  if (authorization) {
    headers.set("authorization", authorization);
  }
  const requestContentType = request.headers.get("content-type");
  if (requestContentType) {
    headers.set("content-type", requestContentType);
  }
  for (const name of ["x-forwarded-for", "x-real-ip", "user-agent", "x-csrf-token", "x-razorpay-signature"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Tells the API this came from a web page, so tokens stay in HttpOnly cookies.
  headers.set("x-browser-client", "web");
  // Lets the API trust the visitor address for rate limits and records.
  const proxySecret = process.env.PROXY_SHARED_SECRET;
  const clientIp =
    request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (proxySecret && clientIp) {
    headers.set("x-proxy-secret", proxySecret);
    headers.set("x-client-ip", clientIp);
  }
  const accept = request.headers.get("accept");
  if (accept) {
    headers.set("accept", accept);
  }

  const method = request.method;
  const body =
    method === "GET" || method === "HEAD"
      ? undefined
      : requestContentType?.includes("multipart/form-data")
        ? await request.arrayBuffer()
        : await request.text();

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
    });
  } catch (error) {
    console.error("API proxy failed:", error);
    return NextResponse.json(
      {
        error:
          "Unable to reach the API server. Please try again in a moment.",
      },
      { status: 502 }
    );
  }

  const upstreamContentType = upstream.headers.get("content-type") || "";
  const isJson = upstreamContentType.includes("application/json");

  const responseBody = isJson
    ? await upstream.text()
    : await upstream.arrayBuffer();

  const responseHeaders = new Headers();
  const passthroughHeaders = [
    "content-type",
    "content-disposition",
    "cache-control",
    "x-content-type-options",
    "content-security-policy",
    "x-preview-only",
    "retry-after",
  ];

  for (const headerName of passthroughHeaders) {
    const value = upstream.headers.get(headerName);
    if (value) {
      responseHeaders.set(headerName, value);
    }
  }

  const location = upstream.headers.get("location");
  if (location) {
    responseHeaders.set("location", location);
  }

  const response = new NextResponse(responseBody, {
    status: upstream.status,
    headers: responseHeaders,
  });

  for (const cookieValue of upstream.headers.getSetCookie()) {
    response.headers.append("set-cookie", cookieValue);
  }

  return response;
}

export async function GET(request: NextRequest) {
  return proxy(request);
}

export async function POST(request: NextRequest) {
  return proxy(request);
}

export async function PUT(request: NextRequest) {
  return proxy(request);
}

export async function PATCH(request: NextRequest) {
  return proxy(request);
}

export async function DELETE(request: NextRequest) {
  return proxy(request);
}
