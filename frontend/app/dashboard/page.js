"use client";

/**
 * Dashboard page ("/dashboard").
 *
 * Features:
 * 1. Upload a PDF resume -> Python backend extracts text & saves to Supabase.
 * 2. Pick a resume + choose a target role (preset dropdown or custom role).
 * 3. Click "Generate 5 Questions" -> Python backend calls Gemini & opens /interview/[id].
 * 4. View Recent Interviews (continue in-progress sessions or review completed reports).
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Navbar from "../../components/Navbar";
import { supabase } from "../../lib/supabase";
import { apiFetch } from "../../lib/api";

// Preset role options for the dropdown
const PRESET_ROLES = [
  "Software Engineer",
  "Backend Python Developer",
  "Frontend Developer",
  "Full-Stack Developer",
  "Data Analyst",
  "Data Scientist",
  "Machine Learning Engineer",
  "Product Manager",
  "DevOps Engineer",
];

const CUSTOM_ROLE_VALUE = "__custom__";

export default function DashboardPage() {
  const router = useRouter();

  // User info
  const [userEmail, setUserEmail] = useState("");

  // Resume list state
  const [resumes, setResumes] = useState([]);
  const [loadingResumes, setLoadingResumes] = useState(true);

  // Recent interviews state
  const [recentInterviews, setRecentInterviews] = useState([]);
  const [loadingInterviews, setLoadingInterviews] = useState(true);

  // PDF upload form state
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState("");

  // Start interview form state
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [roleChoice, setRoleChoice] = useState(PRESET_ROLES[0]);
  const [customRole, setCustomRole] = useState("");
  const [startingInterview, setStartingInterview] = useState(false);
  const [interviewError, setInterviewError] = useState("");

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
      await Promise.all([loadResumes(), loadRecentInterviews()]);
    }

    init();
  }, [router]);

  async function loadResumes() {
    setLoadingResumes(true);
    try {
      const data = await apiFetch("/resumes");
      setResumes(data);
      if (data.length > 0) {
        setSelectedResumeId((current) => current || data[0].id);
      }
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setLoadingResumes(false);
    }
  }

  async function loadRecentInterviews() {
    setLoadingInterviews(true);
    try {
      const data = await apiFetch("/interviews");
      setRecentInterviews(data.slice(0, 5));
    } catch {
      // Non-blocking on dashboard
    } finally {
      setLoadingInterviews(false);
    }
  }

  async function handleUpload(event) {
    event.preventDefault();
    setUploadError("");
    setUploadSuccess("");

    if (!selectedFile) {
      setUploadError("Please choose a PDF file first.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const created = await apiFetch("/resumes/upload", {
        method: "POST",
        body: formData,
      });

      setResumes((prev) => [created, ...prev]);
      setSelectedResumeId(created.id);
      setSelectedFile(null);
      event.target.reset();
      setUploadSuccess(`Uploaded "${created.file_name}" and extracted its text!`);
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(resumeId) {
    setUploadError("");
    setUploadSuccess("");
    try {
      await apiFetch(`/resumes/${resumeId}`, { method: "DELETE" });
      const remaining = resumes.filter((r) => r.id !== resumeId);
      setResumes(remaining);
      if (selectedResumeId === resumeId) {
        setSelectedResumeId(remaining[0]?.id || "");
      }
    } catch (err) {
      setUploadError(err.message);
    }
  }

  async function handleStartInterview(event) {
    event.preventDefault();
    setInterviewError("");

    if (!selectedResumeId) {
      setInterviewError("Please upload and select a resume first.");
      return;
    }

    const finalRole =
      roleChoice === CUSTOM_ROLE_VALUE ? customRole.trim() : roleChoice;

    if (finalRole.length < 2) {
      setInterviewError("Please type a custom role name (at least 2 characters).");
      return;
    }

    setStartingInterview(true);
    try {
      const interview = await apiFetch("/interviews/start", {
        method: "POST",
        body: JSON.stringify({
          resume_id: selectedResumeId,
          role: finalRole,
        }),
      });

      router.push(`/interview/${interview.id}`);
    } catch (err) {
      setInterviewError(err.message);
    } finally {
      setStartingInterview(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#05070d] text-[#f8fafc]">
      <Navbar userEmail={userEmail} />

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {/* Card 1: Upload a Resume PDF */}
        <section className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-6 shadow-lg shadow-black/30">
          <h1 className="text-xl font-bold text-[#f8fafc]">1. Upload Your Resume (PDF)</h1>
          <p className="text-sm text-[#94a3b8] mt-1">
            Upload a text-based PDF (max 5 MB). Our Python backend extracts the text so Gemini
            can tailor your interview questions.
          </p>

          <form
            onSubmit={handleUpload}
            className="mt-4 flex flex-col sm:flex-row gap-3 items-start sm:items-center"
          >
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-[#cbd5e1] file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border file:border-[#3b82f6]/30 file:text-sm file:font-medium file:bg-[#3b82f6]/15 file:text-[#60a5fa] hover:file:bg-[#3b82f6]/25 file:cursor-pointer"
            />
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="shrink-0 px-4 py-2 bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-white text-sm font-medium rounded-lg shadow-md shadow-blue-500/20 transition-colors"
            >
              {uploading ? "Uploading..." : "Upload PDF"}
            </button>
          </form>

          {uploadError && (
            <p className="mt-4 text-sm text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-3">
              {uploadError}
            </p>
          )}

          {uploadSuccess && (
            <p className="mt-4 text-sm text-emerald-200 bg-emerald-950/60 border border-emerald-500/40 rounded-lg p-3">
              {uploadSuccess}
            </p>
          )}
        </section>

        {/* Card 2: Choose a Role & Start Mock Interview */}
        <section className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-6 shadow-lg shadow-black/30">
          <h2 className="text-xl font-bold text-[#f8fafc]">2. Start a Mock Interview</h2>
          <p className="text-sm text-[#94a3b8] mt-1">
            Select a resume and choose your target role. Gemini will generate 5 custom interview questions.
          </p>

          <form onSubmit={handleStartInterview} className="mt-4 space-y-4">
            <div>
              <label className="block text-sm font-medium text-[#cbd5e1] mb-1.5">
                Resume
              </label>
              <select
                value={selectedResumeId}
                onChange={(e) => setSelectedResumeId(e.target.value)}
                disabled={resumes.length === 0 || startingInterview}
                className="w-full px-3.5 py-2.5 bg-[#09090b] text-[#f8fafc] border border-[#1e293b] rounded-lg text-sm focus:outline-none focus:border-[#3b82f6] focus:ring-2 focus:ring-[#3b82f6]/40 disabled:opacity-50"
              >
                {resumes.length === 0 ? (
                  <option value="">Upload a resume above first</option>
                ) : (
                  resumes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.file_name} ({new Date(r.created_at).toLocaleDateString()})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#cbd5e1] mb-1.5">
                Target Role
              </label>
              <select
                value={roleChoice}
                onChange={(e) => setRoleChoice(e.target.value)}
                disabled={startingInterview}
                className="w-full px-3.5 py-2.5 bg-[#09090b] text-[#f8fafc] border border-[#1e293b] rounded-lg text-sm focus:outline-none focus:border-[#3b82f6] focus:ring-2 focus:ring-[#3b82f6]/40 disabled:opacity-50"
              >
                {PRESET_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
                <option value={CUSTOM_ROLE_VALUE}>Other (Type a custom role)</option>
              </select>
            </div>

            {roleChoice === CUSTOM_ROLE_VALUE && (
              <div>
                <label className="block text-sm font-medium text-[#cbd5e1] mb-1.5">
                  Custom Role Name
                </label>
                <input
                  type="text"
                  value={customRole}
                  onChange={(e) => setCustomRole(e.target.value)}
                  placeholder="e.g., AI Solutions Architect, QA Automation Engineer"
                  maxLength={120}
                  disabled={startingInterview}
                  className="w-full px-3.5 py-2.5 bg-[#09090b] text-[#f8fafc] placeholder-[#64748b] border border-[#1e293b] rounded-lg text-sm focus:outline-none focus:border-[#3b82f6] focus:ring-2 focus:ring-[#3b82f6]/40 disabled:opacity-50"
                />
              </div>
            )}

            {interviewError && (
              <p className="text-sm text-red-200 bg-red-950/60 border border-red-500/40 rounded-lg p-3">
                {interviewError}
              </p>
            )}

            <button
              type="submit"
              disabled={startingInterview || resumes.length === 0}
              className="px-5 py-2.5 bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-white text-sm font-semibold rounded-lg shadow-lg shadow-blue-500/20 transition-colors"
            >
              {startingInterview
                ? "Generating 5 questions with Gemini..."
                : "Generate 5 Questions & Start Interview"}
            </button>
          </form>
        </section>

        {/* Card 3: Recent Interviews */}
        <section className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-6 shadow-lg shadow-black/30">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#f8fafc]">Recent Interviews</h2>
            <Link href="/history" className="text-sm text-[#60a5fa] hover:text-[#3b82f6] hover:underline">
              View all &rarr;
            </Link>
          </div>

          {loadingInterviews ? (
            <p className="mt-3 text-sm text-[#94a3b8]">Loading recent interviews...</p>
          ) : recentInterviews.length === 0 ? (
            <p className="mt-3 text-sm text-[#94a3b8]">
              No mock interviews yet. Start one above!
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-[#1e293b]">
              {recentInterviews.map((item) => {
                const isCompleted = item.status === "completed";
                return (
                  <li
                    key={item.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-[#f8fafc]">{item.role}</p>
                        <span
                          className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full capitalize border ${
                            isCompleted
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                              : "bg-[#3b82f6]/15 text-[#60a5fa] border-[#3b82f6]/30"
                          }`}
                        >
                          {item.status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs text-[#94a3b8] mt-1">
                        {item.answered_count}/{item.total_questions} answered &middot;{" "}
                        {isCompleted && item.completed_at
                          ? `Completed ${new Date(item.completed_at).toLocaleDateString()}`
                          : `Started ${new Date(item.created_at).toLocaleDateString()}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      {item.overall_score !== null && item.overall_score !== undefined && (
                        <span className="text-sm font-bold text-[#60a5fa]">
                          {Number(item.overall_score).toFixed(1)}/10
                        </span>
                      )}
                      <Link
                        href={`/interview/${item.id}`}
                        className="text-xs px-3 py-1.5 rounded-lg border border-[#1e293b] bg-[#111827] text-[#cbd5e1] hover:text-[#f8fafc] hover:border-[#3b82f6]/60 transition-colors"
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

        {/* Card 4: List of Uploaded Resumes */}
        <section className="bg-[#0f172a] rounded-xl border border-[#1e293b] p-6 shadow-lg shadow-black/30">
          <h2 className="text-lg font-semibold text-[#f8fafc]">Your Uploaded Resumes</h2>

          {loadingResumes ? (
            <p className="mt-3 text-sm text-[#94a3b8]">Loading your resumes...</p>
          ) : resumes.length === 0 ? (
            <p className="mt-3 text-sm text-[#94a3b8]">
              No resumes uploaded yet. Upload a PDF above to get started.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {resumes.map((resume) => (
                <li
                  key={resume.id}
                  className="bg-[#111827] border border-[#1e293b] rounded-lg p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="font-medium text-[#f8fafc] text-sm">{resume.file_name}</p>
                    <p className="text-xs text-[#94a3b8]">
                      Uploaded on {new Date(resume.created_at).toLocaleString()}
                    </p>
                    <p className="text-xs text-[#cbd5e1] bg-[#09090b] border border-[#1e293b] rounded p-2.5 mt-2 font-mono">
                      {resume.text_preview}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDelete(resume.id)}
                    className="self-start text-xs px-3 py-1.5 rounded-lg border border-red-500/30 bg-red-950/30 text-red-300 hover:bg-red-950/60 transition-colors"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
