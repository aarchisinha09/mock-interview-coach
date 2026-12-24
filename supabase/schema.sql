-- ============================================================
-- AI Mock Interview Coach - Supabase Database & Storage Schema
-- Run this entire script once in the Supabase SQL Editor.
-- ============================================================

-- 1. RESUMES TABLE
-- Stores uploaded resume file info + text extracted by Python
CREATE TABLE IF NOT EXISTS public.resumes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    extracted_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_resumes_user_id ON public.resumes(user_id);

-- 2. INTERVIEWS TABLE
-- Stores each mock interview session for a chosen role
CREATE TABLE IF NOT EXISTS public.interviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    resume_id UUID REFERENCES public.resumes(id) ON DELETE SET NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
    overall_score NUMERIC(4, 2),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interviews_user_id ON public.interviews(user_id);

-- 3. INTERVIEW QUESTIONS TABLE
-- Stores the 5 AI-generated questions, user's answers, and AI scores/feedback
CREATE TABLE IF NOT EXISTS public.interview_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    interview_id UUID NOT NULL REFERENCES public.interviews(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    question_number INT NOT NULL CHECK (question_number BETWEEN 1 AND 5),
    question_text TEXT NOT NULL,
    user_answer TEXT,
    relevance_score INT CHECK (relevance_score BETWEEN 0 AND 10),
    depth_score INT CHECK (depth_score BETWEEN 0 AND 10),
    clarity_score INT CHECK (clarity_score BETWEEN 0 AND 10),
    feedback TEXT,
    answered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (interview_id, question_number)
);

CREATE INDEX IF NOT EXISTS idx_interview_questions_interview_id ON public.interview_questions(interview_id);
CREATE INDEX IF NOT EXISTS idx_interview_questions_user_id ON public.interview_questions(user_id);

-- ============================================================
-- 4. ROW LEVEL SECURITY (RLS) ON TABLES
-- Users can ONLY read, insert, update, or delete their own rows.
-- ============================================================

ALTER TABLE public.resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_questions ENABLE ROW LEVEL SECURITY;

-- Policies for: resumes
DROP POLICY IF EXISTS "Users can view their own resumes" ON public.resumes;
CREATE POLICY "Users can view their own resumes"
    ON public.resumes FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own resumes" ON public.resumes;
CREATE POLICY "Users can insert their own resumes"
    ON public.resumes FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own resumes" ON public.resumes;
CREATE POLICY "Users can delete their own resumes"
    ON public.resumes FOR DELETE
    USING (auth.uid() = user_id);

-- Policies for: interviews
DROP POLICY IF EXISTS "Users can view their own interviews" ON public.interviews;
CREATE POLICY "Users can view their own interviews"
    ON public.interviews FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own interviews" ON public.interviews;
CREATE POLICY "Users can insert their own interviews"
    ON public.interviews FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own interviews" ON public.interviews;
CREATE POLICY "Users can update their own interviews"
    ON public.interviews FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own interviews" ON public.interviews;
CREATE POLICY "Users can delete their own interviews"
    ON public.interviews FOR DELETE
    USING (auth.uid() = user_id);

-- Policies for: interview_questions
DROP POLICY IF EXISTS "Users can view their own interview questions" ON public.interview_questions;
CREATE POLICY "Users can view their own interview questions"
    ON public.interview_questions FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own interview questions" ON public.interview_questions;
CREATE POLICY "Users can insert their own interview questions"
    ON public.interview_questions FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own interview questions" ON public.interview_questions;
CREATE POLICY "Users can update their own interview questions"
    ON public.interview_questions FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own interview questions" ON public.interview_questions;
CREATE POLICY "Users can delete their own interview questions"
    ON public.interview_questions FOR DELETE
    USING (auth.uid() = user_id);

-- ============================================================
-- 5. STORAGE BUCKET & RLS FOR RESUME PDFs
-- Private bucket: files are stored as <user_id>/<uuid>.pdf
-- ============================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('resumes', 'resumes', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users can upload their own resume PDFs" ON storage.objects;
CREATE POLICY "Users can upload their own resume PDFs"
    ON storage.objects FOR INSERT
    WITH CHECK (
        bucket_id = 'resumes'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

DROP POLICY IF EXISTS "Users can view their own resume PDFs" ON storage.objects;
CREATE POLICY "Users can view their own resume PDFs"
    ON storage.objects FOR SELECT
    USING (
        bucket_id = 'resumes'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );

DROP POLICY IF EXISTS "Users can delete their own resume PDFs" ON storage.objects;
CREATE POLICY "Users can delete their own resume PDFs"
    ON storage.objects FOR DELETE
    USING (
        bucket_id = 'resumes'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );
