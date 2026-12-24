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

import { useEffect, useRef, useState } from "react";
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

  // Text-to-speech state (browser speechSynthesis)
  const [speechSupported, setSpeechSupported] = useState(false);
  const [speakingQuestionId, setSpeakingQuestionId] = useState(null);

  // Voice-to-text state (browser SpeechRecognition / webkitSpeechRecognition)
  const [micSupported, setMicSupported] = useState(false);
  const [recordingQuestionId, setRecordingQuestionId] = useState(null);
  const [interimText, setInterimText] = useState("");
  const [micErrors, setMicErrors] = useState({});
  const recognitionRef = useRef(null);

  // Detect browser speech APIs and clean up on unmount/navigation
  useEffect(() => {
    if (typeof window !== "undefined") {
      if ("speechSynthesis" in window) {
        setSpeechSupported(true);
      }
      if ("SpeechRecognition" in window || "webkitSpeechRecognition" in window) {
        setMicSupported(true);
      }
    }
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [interviewId]);

  function stopRecording() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setRecordingQuestionId(null);
    setInterimText("");
  }

  function handleToggleRecord(questionId) {
    if (!micSupported) return;

    // Clicking "Stop Recording" on the active question stops the mic
    if (recordingQuestionId === questionId) {
      stopRecording();
      return;
    }

    // Stop any existing recording or question audio before starting
    stopRecording();
    stopSpeech();
    setMicErrors((prev) => ({ ...prev, [questionId]: "" }));

    const SpeechRecognitionAPI =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "en-US";

      recognition.onresult = (event) => {
        let finalChunk = "";
        let liveChunk = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) {
            finalChunk += transcript;
          } else {
            liveChunk += transcript;
          }
        }

        setInterimText(liveChunk.trim());

        if (finalChunk.trim()) {
          // Append finalized speech into the existing textarea draft and autosave
          setDrafts((prev) => {
            const existing = prev[questionId] || "";
            const separator = existing && !/\s$/.test(existing) ? " " : "";
            const nextValue = `${existing}${separator}${finalChunk.trim()}`;
            try {
              window.localStorage.setItem(getDraftKey(interviewId, questionId), nextValue);
            } catch {
              // ignore storage errors
            }
            return { ...prev, [questionId]: nextValue };
          });
          setQuestionErrors((prev) => ({ ...prev, [questionId]: "" }));
        }
      };

      recognition.onerror = (event) => {
        if (event.error === "aborted") return;
        let msg = "Voice recording stopped unexpectedly. You can keep typing your answer below.";
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          msg = "Microphone permission was denied. Allow mic access in your browser, or type your answer below.";
        } else if (event.error === "no-speech") {
          msg = "No speech detected. Try speaking closer to your mic, or type your answer below.";
        } else if (event.error === "audio-capture") {
          msg = "No microphone was found. Please connect a mic, or type your answer below.";
        }
        setMicErrors((prev) => ({ ...prev, [questionId]: msg }));
        stopRecording();
      };

      recognition.onend = () => {
        setRecordingQuestionId((current) => (current === questionId ? null : current));
        setInterimText("");
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
      };

      recognitionRef.current = recognition;
      setRecordingQuestionId(questionId);
      recognition.start();
    } catch {
      setMicErrors((prev) => ({
        ...prev,
        [questionId]: "Could not start voice recording. You can type your answer below.",
      }));
      stopRecording();
    }
  }

  function stopSpeech() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingQuestionId(null);
  }

  function handleToggleListen(question) {
    if (!speechSupported) return;

    // Clicking "Stop" on the currently speaking question cancels speech
    if (speakingQuestionId === question.id) {
      stopSpeech();
      return;
    }

    // Cancel any previous question speech before starting the new one
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(question.question_text);
    utterance.onend = () => {
      setSpeakingQuestionId((current) => (current === question.id ? null : current));
    };
    utterance.onerror = () => {
      setSpeakingQuestionId((current) => (current === question.id ? null : current));
    };

    setSpeakingQuestionId(question.id);
    window.speechSynthesis.speak(utterance);
  }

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
    stopSpeech();
    stopRecording();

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
    stopSpeech();
    stopRecording();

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
    <div className="min-h-screen bg-[#05070d] text-[#f8fafc]">
      <Navbar userEmail={userEmail} />

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/dashboard" className="text-sm text-[#60a5fa] hover:text-[#3b82f6] hover:underline">
            &larr; Back to Dashboard
          </Link>
          <Link href="/history" className="text-sm text-[#94a3b8] hover:text-[#60a5fa]">
            View Interview History &rarr;
          </Link>
        </div>

        {loading ? (
          <p className="text-sm text-[#94a3b8]">Loading your interview...</p>
        ) : pageError ? (
          <p className="text-sm text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-4">
            {pageError}
          </p>
        ) : (
          <>
            {/* Interview Header & Progress Card */}
            <section className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-6 shadow-lg shadow-black/30 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold text-[#f8fafc]">
                    Mock Interview: {interview.role}
                  </h1>
                  <p className="text-xs text-[#94a3b8] mt-1">
                    Started on {new Date(interview.created_at).toLocaleString()}
                    {interview.completed_at && (
                      <> &middot; Completed on {new Date(interview.completed_at).toLocaleString()}</>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {interview.overall_score !== null && interview.overall_score !== undefined && (
                    <span className="text-sm font-bold px-3 py-1 rounded-full bg-[#3b82f6]/15 text-[#60a5fa] border border-[#3b82f6]/30">
                      Score: {Number(interview.overall_score).toFixed(1)} / 10
                    </span>
                  )}
                  <span
                    className={`text-xs font-semibold px-3 py-1 rounded-full capitalize border ${
                      isCompleted
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                        : "bg-[#3b82f6]/15 text-[#60a5fa] border-[#3b82f6]/30"
                    }`}
                  >
                    {interview.status.replace("_", " ")}
                  </span>
                </div>
              </div>

              {/* Progress bar + Finish button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#1e293b]">
                <div className="flex-1">
                  <div className="flex justify-between text-xs text-[#94a3b8] mb-1.5">
                    <span>
                      Progress: {answeredCount} of {questions.length} questions scored
                    </span>
                    <span className="text-[#cbd5e1] font-medium">
                      {questions.length > 0
                        ? Math.round((answeredCount / questions.length) * 100)
                        : 0}
                      %
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#09090b] border border-[#1e293b] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#3b82f6] transition-all duration-300"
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
                    className="shrink-0 px-4 py-2 rounded-lg bg-[#111827] hover:bg-[#1e293b] border border-[#3b82f6]/40 disabled:opacity-40 text-[#f8fafc] text-xs font-semibold transition-colors"
                  >
                    {finishing
                      ? "Generating Summary..."
                      : "Finish Interview & Generate Summary"}
                  </button>
                )}
              </div>

              {finishError && (
                <p className="text-sm text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-3">
                  {finishError}
                </p>
              )}
            </section>

            {/* Completed Summary Report Card */}
            {interview.summary && (
              <section className="bg-[#0f172a] rounded-xl border border-[#3b82f6]/50 p-6 shadow-xl shadow-blue-950/30 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-[#f8fafc]">
                    Interview Performance Summary
                  </h2>
                  <span className="text-lg font-bold text-[#60a5fa]">
                    {Number(interview.summary.overall_score).toFixed(1)} / 10
                  </span>
                </div>

                <p className="text-sm text-[#cbd5e1] bg-[#3b82f6]/10 border border-[#3b82f6]/30 rounded-lg p-3.5">
                  {interview.summary.overall_verdict}
                </p>

                {/* Dimension averages */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-[#1e293b] p-3.5 bg-[#111827]">
                    <p className="text-xs text-[#94a3b8]">Relevance & Accuracy</p>
                    <p className="text-xl font-bold text-[#f8fafc] mt-1">
                      {Number(interview.summary.dimensions.relevance_avg).toFixed(1)}
                      <span className="text-xs font-normal text-[#94a3b8]"> / 10</span>
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#1e293b] p-3.5 bg-[#111827]">
                    <p className="text-xs text-[#94a3b8]">Depth & Trade-offs</p>
                    <p className="text-xl font-bold text-[#f8fafc] mt-1">
                      {Number(interview.summary.dimensions.depth_avg).toFixed(1)}
                      <span className="text-xs font-normal text-[#94a3b8]"> / 10</span>
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#1e293b] p-3.5 bg-[#111827]">
                    <p className="text-xs text-[#94a3b8]">Clarity & Structure</p>
                    <p className="text-xl font-bold text-[#f8fafc] mt-1">
                      {Number(interview.summary.dimensions.clarity_avg).toFixed(1)}
                      <span className="text-xs font-normal text-[#94a3b8]"> / 10</span>
                    </p>
                  </div>
                </div>

                {/* Strengths & Study Topics */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                      Top Strengths
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-[#cbd5e1] list-disc pl-4">
                      {interview.summary.top_strengths.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-amber-500/30 bg-amber-950/30 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-300">
                      Priority Study Topics
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-[#cbd5e1] list-disc pl-4">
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
                    className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-6 shadow-lg shadow-black/30 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#60a5fa]">
                        Question {q.question_number} of {questions.length}
                      </p>
                      <div className="flex items-center gap-2">
                        {speechSupported && (
                          <button
                            type="button"
                            onClick={() => handleToggleListen(q)}
                            className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-lg border transition-colors ${
                              speakingQuestionId === q.id
                                ? "border-red-500/40 bg-red-950/50 hover:bg-red-950/70 text-red-200"
                                : "border-[#3b82f6]/40 bg-[#111827] hover:bg-[#1e293b] text-[#60a5fa]"
                            }`}
                          >
                            {speakingQuestionId === q.id ? (
                              <>
                                <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
                                <span>Stop</span>
                              </>
                            ) : (
                              <span>Listen Question</span>
                            )}
                          </button>
                        )}
                        {isAnswered && q.average_score !== null && (
                          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Score: {Number(q.average_score).toFixed(1)} / 10
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-base font-medium text-[#f8fafc] leading-relaxed">
                      {q.question_text}
                    </p>

                    {/* Case A: Question already answered -> Read-only Answer + AI Feedback */}
                    {isAnswered ? (
                      <div className="space-y-4 pt-3 border-t border-[#1e293b]">
                        <div>
                          <p className="text-xs font-semibold text-[#94a3b8] uppercase">
                            Your Answer
                          </p>
                          <p className="mt-1.5 text-sm text-[#cbd5e1] whitespace-pre-wrap bg-[#09090b] border border-[#1e293b] rounded-lg p-3.5">
                            {q.user_answer}
                          </p>
                        </div>

                        {/* 3 Rubric Scores */}
                        <div className="grid grid-cols-3 gap-2 sm:gap-3">
                          <div className="rounded-lg bg-[#111827] border border-[#1e293b] p-3 text-center">
                            <p className="text-[11px] text-[#94a3b8]">Relevance</p>
                            <p className="text-base font-bold text-[#60a5fa] mt-0.5">
                              {q.relevance_score}/10
                            </p>
                          </div>
                          <div className="rounded-lg bg-[#111827] border border-[#1e293b] p-3 text-center">
                            <p className="text-[11px] text-[#94a3b8]">Depth</p>
                            <p className="text-base font-bold text-[#60a5fa] mt-0.5">
                              {q.depth_score}/10
                            </p>
                          </div>
                          <div className="rounded-lg bg-[#111827] border border-[#1e293b] p-3 text-center">
                            <p className="text-[11px] text-[#94a3b8]">Clarity</p>
                            <p className="text-base font-bold text-[#60a5fa] mt-0.5">
                              {q.clarity_score}/10
                            </p>
                          </div>
                        </div>

                        {/* Structured AI Feedback */}
                        {q.feedback_detail ? (
                          <div className="space-y-3">
                            <div className="rounded-lg bg-[#3b82f6]/10 border border-[#3b82f6]/30 p-3.5">
                              <p className="text-xs font-semibold text-[#60a5fa] uppercase">
                                AI Verdict
                              </p>
                              <p className="text-sm text-[#f8fafc] mt-1">
                                {q.feedback_detail.verdict}
                              </p>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-3.5">
                                <p className="text-xs font-semibold text-emerald-300 uppercase">
                                  Strengths
                                </p>
                                <ul className="mt-1.5 space-y-1 text-sm text-[#cbd5e1] list-disc pl-4">
                                  {q.feedback_detail.strengths.map((s, idx) => (
                                    <li key={idx}>{s}</li>
                                  ))}
                                </ul>
                              </div>

                              <div className="rounded-lg border border-amber-500/30 bg-amber-950/30 p-3.5">
                                <p className="text-xs font-semibold text-amber-300 uppercase">
                                  Missing Points & Edge Cases
                                </p>
                                <ul className="mt-1.5 space-y-1 text-sm text-[#cbd5e1] list-disc pl-4">
                                  {q.feedback_detail.missing_points.map((m, idx) => (
                                    <li key={idx}>{m}</li>
                                  ))}
                                </ul>
                              </div>
                            </div>

                            <div className="rounded-lg border border-[#1e293b] bg-[#111827] p-3.5">
                              <button
                                type="button"
                                onClick={() => toggleSampleAnswer(q.id)}
                                className="w-full flex items-center justify-between text-xs font-semibold text-[#cbd5e1] uppercase"
                              >
                                <span>Improved Sample Answer</span>
                                <span className="text-[#60a5fa] hover:text-[#3b82f6] normal-case">
                                  {showSample ? "Hide" : "Show"}
                                </span>
                              </button>
                              {showSample && (
                                <p className="mt-2 text-sm text-[#cbd5e1] whitespace-pre-wrap leading-relaxed">
                                  {q.feedback_detail.sample_answer}
                                </p>
                              )}
                            </div>
                          </div>
                        ) : (
                          q.feedback && (
                            <p className="text-sm text-[#cbd5e1] bg-[#111827] border border-[#1e293b] rounded-lg p-3">
                              {q.feedback}
                            </p>
                          )
                        )}
                      </div>
                    ) : isCompleted ? (
                      /* Case B: Interview was finished early without answering this question */
                      <p className="text-xs text-[#94a3b8] italic pt-2 border-t border-[#1e293b]">
                        Not answered before finishing this interview.
                      </p>
                    ) : (
                      /* Case C: Unanswered & In Progress -> Answer Editor */
                      <div className="space-y-3 pt-3 border-t border-[#1e293b]">
                        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-start">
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
                            placeholder="Type your answer here or click Record Answer... Mention specific projects, trade-offs, and results."
                            className="flex-1 w-full px-3.5 py-2.5 bg-[#09090b] text-[#f8fafc] placeholder-[#64748b] border border-[#1e293b] rounded-lg text-sm focus:outline-none focus:border-[#3b82f6] focus:ring-2 focus:ring-[#3b82f6]/40 disabled:opacity-50"
                          />

                          {/* Voice Answer Mic Button (Web Speech API) */}
                          <div className="sm:w-44 shrink-0 flex flex-col gap-2">
                            {micSupported ? (
                              <button
                                type="button"
                                onClick={() => handleToggleRecord(q.id)}
                                disabled={isScoring}
                                className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 ${
                                  recordingQuestionId === q.id
                                    ? "border-red-500/50 bg-red-950/60 hover:bg-red-950/80 text-red-200"
                                    : "border-[#3b82f6]/40 bg-[#111827] hover:bg-[#1e293b] text-[#60a5fa]"
                                }`}
                              >
                                {recordingQuestionId === q.id ? (
                                  <>
                                    <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                                    <span>Stop Recording</span>
                                  </>
                                ) : (
                                  <span>Record Answer</span>
                                )}
                              </button>
                            ) : (
                              <p className="text-xs text-[#94a3b8] bg-[#111827] border border-[#1e293b] rounded-lg p-2.5">
                                Voice input isn&apos;t supported in this browser. Type your answer on the left.
                              </p>
                            )}

                            {recordingQuestionId === q.id && (
                              <p className="text-[11px] text-[#60a5fa] bg-[#3b82f6]/10 border border-[#3b82f6]/30 rounded-lg p-2">
                                {interimText ? `Hearing: "${interimText}"` : "Listening... speak clearly."}
                              </p>
                            )}
                          </div>
                        </div>

                        {micErrors[q.id] && (
                          <p className="text-xs text-amber-200 bg-amber-950/50 border border-amber-500/30 rounded-lg p-2.5">
                            {micErrors[q.id]}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94a3b8]">
                          <div className="flex items-center gap-3">
                            <span>{countWords(draftText)} words</span>
                            <span>{draftText.length} / 8000 chars</span>
                            {draftText.length > 0 && (
                              <span className="text-emerald-400">Draft autosaved</span>
                            )}
                          </div>
                          <span>Shortcut: Ctrl + Enter to submit</span>
                        </div>

                        {qError && (
                          <p className="text-sm text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-3">
                            {qError}
                          </p>
                        )}

                        <div>
                          <button
                            type="button"
                            onClick={() => handleSubmitAnswer(q.id)}
                            disabled={submittingId !== null || draftText.trim().length < 5}
                            className="px-4 py-2 bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-white text-sm font-semibold rounded-lg shadow-md shadow-blue-500/20 transition-colors"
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
