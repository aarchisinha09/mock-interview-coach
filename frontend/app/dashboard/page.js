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
    <div className="min-h-screen bg-slate-50">
      <Navbar userEmail={userEmail} />

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {/* Card 1: Upload a Resume PDF */}
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">1. Upload Your Resume (PDF)</h1>
          <p className="text-sm text-slate-600 mt-1">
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
              className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
            />
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="shrink-0 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg"
            >
              {uploading ? "Uploading..." : "Upload PDF"}
            </button>
          </form>

          {uploadError && (
            <p className="mt-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
              {uploadError}
            </p>
          )}

          {uploadSuccess && (
            <p className="mt-4 text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg p-3">
              {uploadSuccess}
            </p>
          )}
        </section>

        {/* Card 2: Choose a Role & Start Mock Interview */}
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-xl font-bold text-slate-900">2. Start a Mock Interview</h2>
          <p className="text-sm text-slate-600 mt-1">
            Select a resume and choose your target role. Gemini will generate 5 custom interview questions.
          </p>

          <form onSubmit={handleStartInterview} className="mt-4 space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Resume
              </label>
              <select
                value={selectedResumeId}
                onChange={(e) => setSelectedResumeId(e.target.value)}
                disabled={resumes.length === 0 || startingInterview}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Target Role
              </label>
              <select
                value={roleChoice}
                onChange={(e) => setRoleChoice(e.target.value)}
                disabled={startingInterview}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Custom Role Name
                </label>
                <input
                  type="text"
                  value={customRole}
                  onChange={(e) => setCustomRole(e.target.value)}
                  placeholder="e.g., AI Solutions Architect, QA Automation Engineer"
                  maxLength={120}
                  disabled={startingInterview}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}

            {interviewError && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
                {interviewError}
              </p>
            )}

            <button
              type="submit"
              disabled={startingInterview || resumes.length === 0}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg"
            >
              {startingInterview
                ? "Generating 5 questions with Gemini..."
                : "Generate 5 Questions & Start Interview"}
            </button>
          </form>
        </section>

        {/* Card 3: Recent Interviews */}
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">Recent Interviews</h2>
            <Link href="/history" className="text-sm text-indigo-600 hover:underline">
              View all &rarr;
            </Link>
          </div>

          {loadingInterviews ? (
            <p className="mt-3 text-sm text-slate-500">Loading recent interviews...</p>
          ) : recentInterviews.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">
              No mock interviews yet. Start one above!
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {recentInterviews.map((item) => {
                const isCompleted = item.status === "completed";
                return (
                  <li
                    key={item.id}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-slate-900">{item.role}</p>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full capitalize ${
                            isCompleted
                              ? "bg-green-100 text-green-800"
                              : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {item.status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {item.answered_count}/{item.total_questions} answered &middot;{" "}
                        {isCompleted && item.completed_at
                          ? `Completed ${new Date(item.completed_at).toLocaleDateString()}`
                          : `Started ${new Date(item.created_at).toLocaleDateString()}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      {item.overall_score !== null && item.overall_score !== undefined && (
                        <span className="text-sm font-bold text-slate-900">
                          {Number(item.overall_score).toFixed(1)}/10
                        </span>
                      )}
                      <Link
                        href={`/interview/${item.id}`}
                        className="text-xs px-3 py-1.5 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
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
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Your Uploaded Resumes</h2>

          {loadingResumes ? (
            <p className="mt-3 text-sm text-slate-500">Loading your resumes...</p>
          ) : resumes.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">
              No resumes uploaded yet. Upload a PDF above to get started.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {resumes.map((resume) => (
                <li
                  key={resume.id}
                  className="border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="font-medium text-slate-900 text-sm">{resume.file_name}</p>
                    <p className="text-xs text-slate-500">
                      Uploaded on {new Date(resume.created_at).toLocaleString()}
                    </p>
                    <p className="text-xs text-slate-600 bg-slate-50 rounded p-2 mt-2 font-mono">
                      {resume.text_preview}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDelete(resume.id)}
                    className="self-start text-xs px-3 py-1.5 rounded-md border border-red-200 text-red-600 hover:bg-red-50"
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
