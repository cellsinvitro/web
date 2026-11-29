"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { reportPageView } from "@/lib/api-activity";

const VISITOR_KEY = "civ_visitor_id";

function createId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

let fallbackId = "";

function visitorId() {
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = createId();
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    fallbackId ||= createId();
    return fallbackId;
  }
}

/**
 * Reports page visits for the admin monitoring page. Only the path is sent,
 * never the query string, which can contain invitation tokens.
 */
export default function ActivityTracker() {
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    // Wait for sign-in state so the visit is attributed to the right account.
    if (loading || !pathname) return;
    reportPageView(pathname, visitorId()).catch(() => {});
  }, [pathname, userId, loading]);

  return null;
}
