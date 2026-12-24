"use client";

/**
 * Interview History page ("/history").
 *
 * Lists all past and in-progress mock interviews for the logged-in user,
 * showing final scores, completion dates, and links to reopen full review reports.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Navbar from "../../components/Navbar";
import { supabase } from "../../lib/supabase";
import { apiFetch } from "../../lib/api";

export default function HistoryPage() {
  const router = useRouter();

  const [userEmail, setUserEmail] = useState("");
  const [interviews, setInterviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function init() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        router.replace("/login");
        return;
      }

      setUserEmail(session.user.email || "");

      try {
        const data = await apiFetch("/interviews");
        setInterviews(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    init();
  }, [router]);

  const completed = interviews.filter((i) => i.status === "completed");
  const scored = completed.filter(
    (i) => i.overall_score !== null && i.overall_score !== undefined
  );
  const avgScore =
    scored.length > 0
      ? (
          scored.reduce((sum, i) => sum + Number(i.overall_score), 0) /
          scored.length
        ).toFixed(1)
      : null;

  return (
    <div className="min-h-screen bg-[#05070d] text-[#f8fafc]">
      <Navbar userEmail={userEmail} />

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#f8fafc]">Interview History</h1>
            <p className="text-sm text-[#94a3b8] mt-1">
              Review past AI feedback, scores, and sample answers or continue an in-progress session.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="px-4 py-2 bg-[#3b82f6] hover:bg-[#2563eb] text-white text-sm font-semibold rounded-lg shadow-md shadow-blue-500/20 transition-colors"
          >
            + New Interview
          </Link>
        </div>

        {/* Summary Metrics */}
        {!loading && !error && interviews.length > 0 && (
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-4 shadow-lg shadow-black/30">
              <p className="text-xs text-[#94a3b8]">Total Interviews</p>
              <p className="text-2xl font-bold text-[#f8fafc] mt-1">{interviews.length}</p>
            </div>
            <div className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-4 shadow-lg shadow-black/30">
              <p className="text-xs text-[#94a3b8]">Completed</p>
              <p className="text-2xl font-bold text-emerald-400 mt-1">{completed.length}</p>
            </div>
            <div className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-4 shadow-lg shadow-black/30">
              <p className="text-xs text-[#94a3b8]">Average Final Score</p>
              <p className="text-2xl font-bold text-[#60a5fa] mt-1">
                {avgScore ? `${avgScore} / 10` : "—"}
              </p>
            </div>
          </section>
        )}

        {/* Interviews List */}
        <section className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-6 shadow-lg shadow-black/30">
          {loading ? (
            <p className="text-sm text-[#94a3b8]">Loading your interview history...</p>
          ) : error ? (
            <p className="text-sm text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-3">
              {error}
            </p>
          ) : interviews.length === 0 ? (
            <div className="text-center py-8 space-y-3">
              <p className="text-sm text-[#94a3b8]">
                You haven&apos;t taken any mock interviews yet.
              </p>
              <Link
                href="/dashboard"
                className="inline-block px-4 py-2 bg-[#3b82f6] hover:bg-[#2563eb] text-white text-sm font-semibold rounded-lg shadow-md shadow-blue-500/20 transition-colors"
              >
                Start Your First Interview
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-[#1e293b]">
              {interviews.map((item) => {
                const isCompleted = item.status === "completed";
                return (
                  <li
                    key={item.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-[#f8fafc]">{item.role}</p>
                        <span
                          className={`text-xs font-medium px-2.5 py-0.5 rounded-full capitalize border ${
                            isCompleted
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : "bg-[#3b82f6]/15 text-[#60a5fa] border-[#3b82f6]/30"
                          }`}
                        >
                          {item.status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs text-[#94a3b8]">
                        {item.answered_count} of {item.total_questions} answered &middot;{" "}
                        {isCompleted && item.completed_at
                          ? `Completed ${new Date(item.completed_at).toLocaleString()}`
                          : `Started ${new Date(item.created_at).toLocaleString()}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-4">
                      {item.overall_score !== null && item.overall_score !== undefined && (
                        <div className="text-right">
                          <p className="text-xs text-[#94a3b8]">Score</p>
                          <p className="text-base font-bold text-[#60a5fa]">
                            {Number(item.overall_score).toFixed(1)} / 10
                          </p>
                        </div>
                      )}
                      <Link
                        href={`/interview/${item.id}`}
                        className="px-3.5 py-2 rounded-lg border border-[#1e293b] bg-[#111827] hover:border-[#3b82f6]/60 text-sm font-medium text-[#cbd5e1] hover:text-[#f8fafc] transition-colors"
                      >
                        {isCompleted ? "Review Report" : "Continue"}
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
