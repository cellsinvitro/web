"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { navItems } from "@/components/AdminSidebar";
import { useAuth } from "@/context/AuthContext";

/** Admin navigation for narrow screens, where the sidebar is hidden. */
export default function AdminMobileNav() {
  const pathname = usePathname();
  const { logout } = useAuth();
  const activeRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);

  return (
    <div className="sticky top-0 z-30 border-b border-slate-200 bg-white md:hidden">
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <p className="text-sm font-bold text-slate-950">CellsInVitro Admin</p>
        <div className="flex items-center gap-3 text-xs font-semibold">
          <Link href="/" className="text-slate-600">Website</Link>
          <button type="button" onClick={() => logout()} className="text-red-600">Logout</button>
        </div>
      </div>
      <nav aria-label="Admin" className="flex gap-2 overflow-x-auto px-4 py-3">
        {navItems.map((item) => {
          const active = item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              ref={active ? activeRef : undefined}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                active ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
