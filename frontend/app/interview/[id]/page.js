"use client";

/**
 * Interview Room & Review Report page ("/interview/[id]").
 *
 * Features:
 * - Answer editor per question: textarea, live word & character count,
 *   localStorage draft autosave (survives page reloads), Ctrl+Enter shortcut,
 *   and duplicate-submit guard.
 * - Calls FastAPI `POST /interviews/{id}/questions/{q_id}/answer` to score with Gemini.
 * - Displays 3 rubric scores (out of 10), concise verdict, strengths, missing points,
 *   and an improved sample answer.
 * - "Finish Interview & Generate Summary" button + full read-only review report once completed.
 */

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Navbar from "../../../components/Navbar";
import { supabase } from "../../../lib/supabase";
import { apiFetch } from "../../../lib/api";

// Helper to count words cleanly
function countWords(text) {
  const trimmed = (text || "").trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

// Helper for localStorage draft key
function getDraftKey(interviewId, questionId) {
  return `interview_draft_${interviewId}_${questionId}`;
}

export default function InterviewPage() {
  const router = useRouter();
  const params = useParams();
  const interviewId = params.id;

  const [userEmail, setUserEmail] = useState("");
  const [interview, setInterview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");

  // Map of { [questionId]: draftText } for unanswered questions
  const [drafts, setDrafts] = useState({});
  // Tracks which question is currently being scored (guards against double submit)
  const [submittingId, setSubmittingId] = useState(null);
  // Map of { [questionId]: errorMessage }
  const [questionErrors, setQuestionErrors] = useState({});
  // Track which sample answers are expanded (default: open)
  const [openSamples, setOpenSamples] = useState({});

  // Finish interview button state
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState("");

  useEffect(() => {
    async function loadInterview() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        router.replace("/login");
        return;
      }

      setUserEmail(session.user.email || "");

      try {
        const data = await apiFetch(`/interviews/${interviewId}`);
        setInterview(data);

        // Restore any saved localStorage drafts for unanswered questions
        const restoredDrafts = {};
        for (const q of data.questions || []) {
          if (!q.answered_at) {
            const saved = window.localStorage.getItem(getDraftKey(interviewId, q.id));
            if (saved) {
              restoredDrafts[q.id] = saved;
            }
          }
        }
        setDrafts(restoredDrafts);
      } catch (err) {
        setPageError(err.message);
      } finally {
        setLoading(false);
      }
    }

    if (interviewId) {
      loadInterview();
    }
  }, [interviewId, router]);

  // Update draft text and autosave to localStorage
  function handleDraftChange(questionId, value) {
    setDrafts((prev) => ({ ...prev, [questionId]: value }));
    setQuestionErrors((prev) => ({ ...prev, [questionId]: "" }));
    try {
      window.localStorage.setItem(getDraftKey(interviewId, questionId), value);
    } catch {
      // Ignore storage quota errors in private browsing
    }
  }

  // Submit one question's answer to FastAPI for Gemini scoring
  async function handleSubmitAnswer(questionId) {
    // Guard against duplicate submission while already scoring
    if (submittingId) return;

    const answerText = (drafts[questionId] || "").trim();
    if (answerText.length < 5) {
      setQuestionErrors((prev) => ({
        ...prev,
        [questionId]: "Please write at least 5 characters before submitting.",
      }));
      return;
    }

    setSubmittingId(questionId);
    setQuestionErrors((prev) => ({ ...prev, [questionId]: "" }));
    setFinishError("");

    try {
      const result = await apiFetch(
        `/interviews/${interviewId}/questions/${questionId}/answer`,
        {
          method: "POST",
          body: JSON.stringify({ answer: answerText }),
        }
      );

      // Clear localStorage draft now that the answer is saved in Supabase
      try {
        window.localStorage.removeItem(getDraftKey(interviewId, questionId));
      } catch {
        // ignore
      }

      // Update interview state in place with the scored question + status + optional summary
      setInterview((prev) => {
        if (!prev) return prev;
        const updatedQuestions = prev.questions.map((q) =>
          q.id === questionId ? result.question : q
        );
        return {
          ...prev,
          status: result.interview_status,
          overall_score: result.overall_score,
          completed_at:
            result.interview_status === "completed"
              ? result.question.answered_at
              : prev.completed_at,
          questions: updatedQuestions,
          summary: result.summary || prev.summary,
        };
      });
    } catch (err) {
      setQuestionErrors((prev) => ({
        ...prev,
        [questionId]: err.message || "Failed to score answer. Your draft is safe — please retry.",
      }));
    } finally {
      setSubmittingId(null);
    }
  }

  // Finish interview & generate summary report
  async function handleFinishInterview() {
    if (finishing || submittingId) return;
    setFinishing(true);
    setFinishError("");

    try {
      const completedInterview = await apiFetch(`/interviews/${interviewId}/finish`, {
        method: "POST",
      });
      setInterview(completedInterview);
    } catch (err) {
      setFinishError(err.message || "Could not finish interview. Please try again.");
    } finally {
      setFinishing(false);
    }
  }

  function toggleSampleAnswer(questionId) {
    setOpenSamples((prev) => ({
      ...prev,
      [questionId]: prev[questionId] === false ? true : false,
    }));
  }

  const questions = interview?.questions || [];
  const answeredCount = questions.filter((q) => q.answered_at !== null).length;
  const isCompleted = interview?.status === "completed";

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar userEmail={userEmail} />

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/dashboard" className="text-sm text-indigo-600 hover:underline">
            &larr; Back to Dashboard
          </Link>
          <Link href="/history" className="text-sm text-slate-600 hover:text-indigo-600">
            View Interview History &rarr;
          </Link>
        </div>

        {loading ? (
          <p className="text-sm text-slate-500">Loading your interview...</p>
        ) : pageError ? (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-4">
            {pageError}
          </p>
        ) : (
          <>
            {/* Interview Header & Progress Card */}
            <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">
                    Mock Interview: {interview.role}
                  </h1>
                  <p className="text-xs text-slate-500 mt-1">
                    Started on {new Date(interview.created_at).toLocaleString()}
                    {interview.completed_at && (
                      <> &middot; Completed on {new Date(interview.completed_at).toLocaleString()}</>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {interview.overall_score !== null && interview.overall_score !== undefined && (
                    <span className="text-sm font-bold px-3 py-1 rounded-full bg-slate-100 text-slate-900">
                      Score: {Number(interview.overall_score).toFixed(1)} / 10
                    </span>
                  )}
                  <span
                    className={`text-xs font-semibold px-3 py-1 rounded-full capitalize ${
                      isCompleted
                        ? "bg-green-100 text-green-800"
                        : "bg-indigo-50 text-indigo-700"
                    }`}
                  >
                    {interview.status.replace("_", " ")}
                  </span>
                </div>
              </div>

              {/* Progress bar + Finish button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex-1">
                  <div className="flex justify-between text-xs text-slate-600 mb-1">
                    <span>
                      Progress: {answeredCount} of {questions.length} questions scored
                    </span>
                    <span>
                      {questions.length > 0
                        ? Math.round((answeredCount / questions.length) * 100)
                        : 0}
                      %
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-300"
                      style={{
                        width: `${
                          questions.length > 0 ? (answeredCount / questions.length) * 100 : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {!isCompleted && (
                  <button
                    type="button"
                    onClick={handleFinishInterview}
                    disabled={finishing || submittingId !== null || answeredCount === 0}
                    className="shrink-0 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium"
                  >
                    {finishing
                      ? "Generating Summary..."
                      : "Finish Interview & Generate Summary"}
                  </button>
                )}
              </div>

              {finishError && (
                <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
                  {finishError}
                </p>
              )}
            </section>

            {/* Completed Summary Report Card */}
            {interview.summary && (
              <section className="bg-white rounded-xl border-2 border-indigo-200 p-6 shadow-sm space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-900">
                    Interview Performance Summary
                  </h2>
                  <span className="text-lg font-bold text-indigo-700">
                    {Number(interview.summary.overall_score).toFixed(1)} / 10
                  </span>
                </div>

                <p className="text-sm text-slate-700 bg-indigo-50/60 border border-indigo-100 rounded-lg p-3">
                  {interview.summary.overall_verdict}
                </p>

                {/* Dimension averages */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                    <p className="text-xs text-slate-500">Relevance & Accuracy</p>
                    <p className="text-xl font-bold text-slate-900 mt-1">
                      {Number(interview.summary.dimensions.relevance_avg).toFixed(1)}
                      <span className="text-xs font-normal text-slate-500"> / 10</span>
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                    <p className="text-xs text-slate-500">Depth & Trade-offs</p>
                    <p className="text-xl font-bold text-slate-900 mt-1">
                      {Number(interview.summary.dimensions.depth_avg).toFixed(1)}
                      <span className="text-xs font-normal text-slate-500"> / 10</span>
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                    <p className="text-xs text-slate-500">Clarity & Structure</p>
                    <p className="text-xl font-bold text-slate-900 mt-1">
                      {Number(interview.summary.dimensions.clarity_avg).toFixed(1)}
                      <span className="text-xs font-normal text-slate-500"> / 10</span>
                    </p>
                  </div>
                </div>

                {/* Strengths & Study Topics */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-green-200 bg-green-50/50 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-green-800">
                      Top Strengths
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-slate-700 list-disc pl-4">
                      {interview.summary.top_strengths.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                      Priority Study Topics
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-slate-700 list-disc pl-4">
                      {interview.summary.priority_study_topics.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            )}

            {/* 5 Question Cards */}
            <section className="space-y-4">
              {questions.map((q) => {
                const isAnswered = q.answered_at !== null;
                const isScoring = submittingId === q.id;
                const draftText = drafts[q.id] || "";
                const qError = questionErrors[q.id];
                const showSample = openSamples[q.id] !== false;

                return (
                  <div
                    key={q.id}
                    className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                        Question {q.question_number} of {questions.length}
                      </p>
                      {isAnswered && q.average_score !== null && (
                        <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-green-50 text-green-700 border border-green-200">
                          Score: {Number(q.average_score).toFixed(1)} / 10
                        </span>
                      )}
                    </div>

                    <p className="text-base font-medium text-slate-900">
                      {q.question_text}
                    </p>

                    {/* Case A: Question already answered -> Read-only Answer + AI Feedback */}
                    {isAnswered ? (
                      <div className="space-y-4 pt-2 border-t border-slate-100">
                        <div>
                          <p className="text-xs font-semibold text-slate-500 uppercase">
                            Your Answer
                          </p>
                          <p className="mt-1 text-sm text-slate-800 whitespace-pre-wrap bg-slate-50 border border-slate-200 rounded-lg p-3">
                            {q.user_answer}
                          </p>
                        </div>

                        {/* 3 Rubric Scores */}
                        <div className="grid grid-cols-3 gap-2 sm:gap-3">
                          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-center">
                            <p className="text-[11px] text-slate-500">Relevance</p>
                            <p className="text-base font-bold text-slate-900">
                              {q.relevance_score}/10
                            </p>
                          </div>
                          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-center">
                            <p className="text-[11px] text-slate-500">Depth</p>
                            <p className="text-base font-bold text-slate-900">
                              {q.depth_score}/10
                            </p>
                          </div>
                          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-center">
                            <p className="text-[11px] text-slate-500">Clarity</p>
                            <p className="text-base font-bold text-slate-900">
                              {q.clarity_score}/10
                            </p>
                          </div>
                        </div>

                        {/* Structured AI Feedback */}
                        {q.feedback_detail ? (
                          <div className="space-y-3">
                            <div className="rounded-lg bg-indigo-50/50 border border-indigo-100 p-3">
                              <p className="text-xs font-semibold text-indigo-800 uppercase">
                                AI Verdict
                              </p>
                              <p className="text-sm text-slate-800 mt-1">
                                {q.feedback_detail.verdict}
                              </p>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="rounded-lg border border-green-200 bg-green-50/40 p-3">
                                <p className="text-xs font-semibold text-green-800 uppercase">
                                  Strengths
                                </p>
                                <ul className="mt-1.5 space-y-1 text-sm text-slate-700 list-disc pl-4">
                                  {q.feedback_detail.strengths.map((s, idx) => (
                                    <li key={idx}>{s}</li>
                                  ))}
                                </ul>
                              </div>

                              <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                                <p className="text-xs font-semibold text-amber-800 uppercase">
                                  Missing Points & Edge Cases
                                </p>
                                <ul className="mt-1.5 space-y-1 text-sm text-slate-700 list-disc pl-4">
                                  {q.feedback_detail.missing_points.map((m, idx) => (
                                    <li key={idx}>{m}</li>
                                  ))}
                                </ul>
                              </div>
                            </div>

                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                              <button
                                type="button"
                                onClick={() => toggleSampleAnswer(q.id)}
                                className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 uppercase"
                              >
                                <span>Improved Sample Answer</span>
                                <span className="text-indigo-600 normal-case">
                                  {showSample ? "Hide" : "Show"}
                                </span>
                              </button>
                              {showSample && (
                                <p className="mt-2 text-sm text-slate-700 whitespace-pre-wrap">
                                  {q.feedback_detail.sample_answer}
                                </p>
                              )}
                            </div>
                          </div>
                        ) : (
                          q.feedback && (
                            <p className="text-sm text-slate-700 bg-slate-50 rounded-lg p-3">
                              {q.feedback}
                            </p>
                          )
                        )}
                      </div>
                    ) : isCompleted ? (
                      /* Case B: Interview was finished early without answering this question */
                      <p className="text-xs text-slate-500 italic pt-2 border-t border-slate-100">
                        Not answered before finishing this interview.
                      </p>
                    ) : (
                      /* Case C: Unanswered & In Progress -> Answer Editor */
                      <div className="space-y-3 pt-2 border-t border-slate-100">
                        <textarea
                          rows={5}
                          value={draftText}
                          onChange={(e) => handleDraftChange(q.id, e.target.value)}
                          onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                              e.preventDefault();
                              handleSubmitAnswer(q.id);
                            }
                          }}
                          disabled={isScoring}
                          placeholder="Type your answer here... Mention specific projects, trade-offs, and results where relevant."
                          className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                          <div className="flex items-center gap-3">
                            <span>{countWords(draftText)} words</span>
                            <span>{draftText.length} / 8000 chars</span>
                            {draftText.length > 0 && (
                              <span className="text-green-700">Draft autosaved</span>
                            )}
                          </div>
                          <span>Shortcut: Ctrl + Enter to submit</span>
                        </div>

                        {qError && (
                          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
                            {qError}
                          </p>
                        )}

                        <div>
                          <button
                            type="button"
                            onClick={() => handleSubmitAnswer(q.id)}
                            disabled={submittingId !== null || draftText.trim().length < 5}
                            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg"
                          >
                            {isScoring
                              ? "Scoring with Gemini..."
                              : "Submit & Score Question"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
