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
    <div className="min-h-screen bg-slate-50">
      <Navbar userEmail={userEmail} />

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Interview History</h1>
            <p className="text-sm text-slate-600 mt-1">
              Review past AI feedback, scores, and sample answers or continue an in-progress session.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg"
          >
            + New Interview
          </Link>
        </div>

        {/* Summary Metrics */}
        {!loading && !error && interviews.length > 0 && (
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <p className="text-xs text-slate-500">Total Interviews</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{interviews.length}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <p className="text-xs text-slate-500">Completed</p>
              <p className="text-2xl font-bold text-green-700 mt-1">{completed.length}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
              <p className="text-xs text-slate-500">Average Final Score</p>
              <p className="text-2xl font-bold text-indigo-700 mt-1">
                {avgScore ? `${avgScore} / 10` : "—"}
              </p>
            </div>
          </section>
        )}

        {/* Interviews List */}
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          {loading ? (
            <p className="text-sm text-slate-500">Loading your interview history...</p>
          ) : error ? (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
              {error}
            </p>
          ) : interviews.length === 0 ? (
            <div className="text-center py-8 space-y-3">
              <p className="text-sm text-slate-600">
                You haven&apos;t taken any mock interviews yet.
              </p>
              <Link
                href="/dashboard"
                className="inline-block px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg"
              >
                Start Your First Interview
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {interviews.map((item) => {
                const isCompleted = item.status === "completed";
                return (
                  <li
                    key={item.id}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-slate-900">{item.role}</p>
                        <span
                          className={`text-xs font-medium px-2.5 py-0.5 rounded-full capitalize ${
                            isCompleted
                              ? "bg-green-100 text-green-800"
                              : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {item.status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {item.answered_count} of {item.total_questions} answered &middot;{" "}
                        {isCompleted && item.completed_at
                          ? `Completed ${new Date(item.completed_at).toLocaleString()}`
                          : `Started ${new Date(item.created_at).toLocaleString()}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-4">
                      {item.overall_score !== null && item.overall_score !== undefined && (
                        <div className="text-right">
                          <p className="text-xs text-slate-500">Score</p>
                          <p className="text-base font-bold text-slate-900">
                            {Number(item.overall_score).toFixed(1)} / 10
                          </p>
                        </div>
                      )}
                      <Link
                        href={`/interview/${item.id}`}
                        className="px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-100 text-sm font-medium text-slate-700"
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
