# AI Interview Coach

**Author:** Aarchi Sinha

Full-stack AI mock interview platform designed for resume-based question generation, structured scoring, a Black & Blue dark UI (`#09090b`, `#111827`, `#3b82f6`), and browser-native voice controls. Users can upload a PDF resume, rehearse multi-question interviews, listen to questions aloud, dictate answers with manual review/editing, and inspect per-question evaluation breakdowns while keeping backend API contracts unchanged.

Below is a full breakdown of what is in the repository, how the voice and quota stack works, where code lives, and how to run it locally.

## Overview

### Key Features
- Resume-grounded mock interview sessions generated from uploaded PDF resumes
- 5-question interview flow with per-question scores, AI verdicts, strengths, and missing edge cases
- Browser-native Text-to-Speech (`speechSynthesis` for Listen Question / Stop)
- Browser-native Speech-to-Text (`SpeechRecognition` / `webkitSpeechRecognition` for Record Answer) with manual review and editing before submit
- Black & Blue dark UI (`#09090b`, `#111827`, `#3b82f6`) with keyboard submit support (`Ctrl + Enter`)
- History and Dashboard views for tracking past mock interview sessions

**Goal:** A practical, quota-safe mock interview coach that keeps LLM usage strictly within a 20 RPD cap and avoids extra API costs for voice I/O.

## Architecture

- **Frontend:** Next.js (App Router) + Tailwind CSS (`frontend/`)
- **Backend:** FastAPI / Python (`backend/`)
- **Database & Auth:** Supabase (`supabase/` + environment config)
- **AI Scoring & Generation:** Google Gemini (20 RPD cap)
- **Voice Layer:** Client-side Web Speech API (`speechSynthesis` and `SpeechRecognition`)

**Pattern:** Decoupled client-server architecture where voice controls live strictly in the browser UI and preserve existing scoring/persistence endpoints.

## Voice & Quota Fundamentals in Use

- **Zero-LLM Voice Stack:** TTS and STT run locally in supported browsers rather than routing audio through paid speech or extra LLM endpoints.
- **Manual Review Over Aggressive Autocorrect:** Technical terms (`LangChain`, `ChromaDB`, `Pytest`, `FastAPI`, `yfinance`, MCP/tool names) are reviewed/edited directly in the textarea before scoring so transcription slips do not distort evaluation.
- **Lifecycle Cleanup:** Speech synthesis stops cleanly on route or question transitions to prevent overlapping audio.
- **Quota Guardrails:** Gemini requests are budgeted around a 20 RPD cap; backend scoring and schema contracts stay untouched during UI iterations.

## Workflow

1. **Configure Environment Variables**
   Set up backend and frontend `.env` files (see `.env.example` if present) with Supabase and Gemini credentials while respecting the 20 RPD limit.
2. **Start the Backend**
   Activate your virtual environment in `backend/` and run the FastAPI server on `http://localhost:8000`.
3. **Start the Frontend**
   Install dependencies in `frontend/` and start Next.js on `http://localhost:3000`.
4. **Generate a Session**
   Log in, upload a resume PDF from the dashboard, and generate a 5-question interview session.
5. **Rehearse with Voice**
   Click **Listen Question** to hear prompts, use **Record Answer** to dictate into the textarea, fix any technical terms manually, and submit.
6. **Review Feedback**
   Inspect overall/dimension scores (`Relevance`, `Depth`, `Clarity`), AI verdict, strengths, and missing edge cases, then revisit past runs in **History**.

## Request Flow Quick Map

- **Dashboard:** `/dashboard` — resume upload, session setup, and active interviews
- **Interview Flow:** `/interview/[sessionId]` — 5-question runner, TTS/STT controls, and per-question scoring
- **History:** `/history` — completed and in-progress interview sessions
- **Backend API:** FastAPI routes on `http://localhost:8000` — auth/session handling, resume parsing, question generation, and answer evaluation

## File Map

- `frontend/` — Next.js App Router pages, Black & Blue UI components, and Web Speech API controls
- `backend/` — FastAPI endpoints, Gemini integration, and scoring logic
- `supabase/` — Database migrations, schema, or auth setup files
- `README.md` — Project overview and setup guide
- `.gitignore` — Excludes `.env`, `.next`, virtual environments, and build artifacts

## Quick Start

```powershell
# 1. Backend
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 2. Frontend (new terminal)
cd frontend
npm install
npm run dev -- -p 3000
