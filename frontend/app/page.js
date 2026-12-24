"use client";

/**
 * Home page ("/"):
 * Checks if the user is already logged in.
 * - If yes -> go to /dashboard
 * - If no  -> go to /login
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";

export default function HomePage() {
  const router = useRouter();

  // `useEffect` runs automatically once when the page loads
  useEffect(() => {
    async function checkLogin() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session) {
        router.replace("/dashboard");
      } else {
        router.replace("/login");
      }
    }

    checkLogin();
  }, [router]);

  return (
    <main className="min-h-screen bg-[#05070d] flex items-center justify-center">
      <div className="flex items-center gap-3 text-[#94a3b8] text-sm">
        <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#3b82f6] animate-pulse" />
        <span>Loading AI Interview Coach...</span>
      </div>
    </main>
  );
}
