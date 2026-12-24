"use client";

/**
 * Login & Sign Up page ("/login").
 *
 * Uses Supabase Auth directly in the browser to create an account or sign in.
 * Once logged in, Supabase stores the session token in the browser so `apiFetch`
 * can send it to our Python FastAPI backend on every request.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";

export default function LoginPage() {
  const router = useRouter();

  // React state variables (changing these automatically re-renders the UI)
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function handleSubmit(event) {
    // Prevent the browser from refreshing the page on form submit
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);

    try {
      if (isSignUp) {
        // Create a new user account in Supabase
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
        });
        if (signUpError) throw signUpError;

        // If email confirmation is turned off, Supabase logs the user in immediately
        if (data.session) {
          router.push("/dashboard");
        } else {
          setMessage("Account created! Please check your email to confirm, then log in.");
        }
      } else {
        // Log in an existing user
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) throw signInError;

        router.push("/dashboard");
      }
    } catch (err) {
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#05070d] flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-[#0f172a] rounded-2xl shadow-2xl shadow-black/50 border border-[#1e293b] p-8">
        <div className="flex justify-center mb-3">
          <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider px-3 py-1 rounded-full bg-[#3b82f6]/15 text-[#60a5fa] border border-[#3b82f6]/30">
            <span className="w-2 h-2 rounded-full bg-[#3b82f6]" />
            AI Interview Coach
          </span>
        </div>

        <h1 className="text-2xl font-bold text-[#f8fafc] text-center">
          {isSignUp ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-sm text-[#94a3b8] text-center mt-1">
          {isSignUp
            ? "Sign up to start practicing resume-tailored interviews"
            : "Sign in to continue your mock interview prep"}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#cbd5e1] mb-1.5">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 bg-[#09090b] text-[#f8fafc] placeholder-[#64748b] border border-[#1e293b] rounded-lg text-sm focus:outline-none focus:border-[#3b82f6] focus:ring-2 focus:ring-[#3b82f6]/40"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[#cbd5e1] mb-1.5">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full px-3.5 py-2.5 bg-[#09090b] text-[#f8fafc] placeholder-[#64748b] border border-[#1e293b] rounded-lg text-sm focus:outline-none focus:border-[#3b82f6] focus:ring-2 focus:ring-[#3b82f6]/40"
            />
          </div>

          {error && (
            <p className="text-sm text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-3">
              {error}
            </p>
          )}

          {message && (
            <p className="text-sm text-emerald-200 bg-emerald-950/60 border border-emerald-500/40 rounded-lg p-3">
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-lg shadow-blue-500/20 transition-colors"
          >
            {loading ? "Please wait..." : isSignUp ? "Create Account" : "Sign In"}
          </button>
        </form>

        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setError("");
              setMessage("");
            }}
            className="text-sm text-[#60a5fa] hover:text-[#3b82f6] hover:underline"
          >
            {isSignUp
              ? "Already have an account? Sign in"
              : "Need an account? Sign up"}
          </button>
        </div>
      </div>
    </main>
  );
}
