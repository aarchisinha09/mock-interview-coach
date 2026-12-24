"use client";

/**
 * Top navigation bar shown on logged-in pages (Dashboard, Interview, History).
 *
 * Note for Python devs:
 * `"use client"` at the top tells Next.js this file runs in the browser
 * (needed whenever a component uses clicks, state, or browser APIs).
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

export default function Navbar({ userEmail }) {
  const router = useRouter();

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
  }

  return (
    <header className="bg-white border-b border-slate-200">
      <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between">
        {/* Left side: App title + navigation links */}
        <div className="flex items-center gap-6">
          <Link href="/dashboard" className="text-lg font-bold text-indigo-600">
            AI Interview Coach
          </Link>
          <nav className="flex items-center gap-4 text-sm font-medium text-slate-600">
            <Link href="/dashboard" className="hover:text-indigo-600">
              Dashboard
            </Link>
            <Link href="/history" className="hover:text-indigo-600">
              History
            </Link>
          </nav>
        </div>

        {/* Right side: Logged-in user email + Log out button */}
        <div className="flex items-center gap-3">
          {userEmail && (
            <span className="text-xs text-slate-500 hidden sm:inline">
              {userEmail}
            </span>
          )}
          <button
            onClick={handleLogout}
            className="text-sm px-3 py-1.5 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
          >
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}
