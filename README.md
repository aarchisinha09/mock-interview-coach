# AI Interview Coach

Full-stack AI mock interview app with resume-based question generation, structured scoring, a Black & Blue dark UI (`#09090b`, `#111827`, `#3b82f6`), and browser-native voice controls.

## Features
- **Resume-aware Mock Interviews:** Upload PDF resumes and generate tailored questions.
- **Voice Controls (Zero extra LLM calls):** Browser `speechSynthesis` (Listen Question / Stop) and `SpeechRecognition` (Record Answer with manual review/edit before submit).
- **Quota-safe Architecture:** Uses Gemini with a strict 20 RPD usage cap and unchanged backend API contracts.

## Tech Stack
- **Frontend:** Next.js (App Router), Tailwind CSS
- **Backend:** FastAPI (Python)
- **Database / Auth:** Supabase

## Local Setup
1. Start backend on `http://localhost:8000`.
2. Start frontend on `http://localhost:3000` (`npm run dev -- -p 3000`).
