"use client";

/**
 * Top navigation bar shown on logged-in pages (Dashboard, Interview, History).
 *
 * Note for Python devs:
 * `"use client"` at the top tells Next.js this file runs in the browser
 * (needed whenever a component uses clicks, state, or browser APIs).
 */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

export default function Navbar({ userEmail }) {
  const router = useRouter();
  const pathname = usePathname();

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
  }

  const isDashboard = pathname === "/dashboard";
  const isHistory = pathname === "/history";

  return (
    <header className="sticky top-0 z-20 bg-[#09090b]/90 backdrop-blur border-b border-[#1e293b]">
      <div className="max-w-4xl mx-auto px-4 py-3.5 flex items-center justify-between">
        {/* Left side: App title + navigation links */}
        <div className="flex items-center gap-6">
          <Link
            href="/dashboard"
            className="text-lg font-bold tracking-tight text-[#f8fafc] flex items-center gap-2"
          >
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#3b82f6] shadow-[0_0_10px_#3b82f6]" />
            <span>
              AI Interview <span className="text-[#3b82f6]">Coach</span>
            </span>
          </Link>
          <nav className="flex items-center gap-2 text-sm font-medium">
            <Link
              href="/dashboard"
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                isDashboard
                  ? "bg-[#3b82f6]/15 text-[#60a5fa] border border-[#3b82f6]/30"
                  : "text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#0f172a]"
              }`}
            >
              Dashboard
            </Link>
            <Link
              href="/history"
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                isHistory
                  ? "bg-[#3b82f6]/15 text-[#60a5fa] border border-[#3b82f6]/30"
                  : "text-[#94a3b8] hover:text-[#f8fafc] hover:bg-[#0f172a]"
              }`}
            >
              History
            </Link>
          </nav>
        </div>

        {/* Right side: Logged-in user email + Log out button */}
        <div className="flex items-center gap-3">
          {userEmail && (
            <span className="text-xs text-[#94a3b8] hidden sm:inline">
              {userEmail}
            </span>
          )}
          <button
            onClick={handleLogout}
            className="text-sm px-3 py-1.5 rounded-lg border border-[#1e293b] bg-[#0f172a] text-[#cbd5e1] hover:text-[#f8fafc] hover:border-[#3b82f6]/50 transition-colors"
          >
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}
