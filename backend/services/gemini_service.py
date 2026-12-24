"""
Gemini API service.

All AI calls live here in the Python backend, use an explicit HTTP timeout,
retry briefly with backoff on transient 504/503/ServerError responses,
fall back to GEMINI_FALLBACK_MODEL if the primary model fails with 504/503,
log latency/status/errors safely (never secrets), and validate every JSON
response with Pydantic before using it.
"""

import logging
import re
import time
import httpx
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import ValidationError

from config import settings
from schemas import (
    AnswerEvaluation,
    DimensionBreakdown,
    GeneratedQuestions,
    GeneratedSummaryAI,
    InterviewSummaryOut,
    QuestionOut,
)

# Use uvicorn's error logger so INFO/WARNING lines always appear in the uvicorn terminal
logger = logging.getLogger("uvicorn.error")

# Short backoff (seconds) before retrying a transient 504/503/ServerError
RETRY_BACKOFF_SECONDS = 1.5


class GeminiServiceError(Exception):
    """Clean, user-friendly error raised when a Gemini API call fails."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _get_gemini_client(timeout_ms: int | None = None) -> genai.Client:
    """Create a Gemini client with an explicit request timeout (in milliseconds)."""
    return genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=timeout_ms or settings.gemini_timeout_ms),
    )


def _extract_json_block(raw_text: str) -> str:
    """Strip accidental ```json ... ``` fences if the model wraps its JSON."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\}|\[.*\])\s*```", cleaned, re.DOTALL)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def _is_transient_error(exc: Exception) -> bool:
    """Return True for transient server/timeout errors worth retrying or falling back."""
    code = getattr(exc, "code", None)
    lower = str(exc).lower()
    if isinstance(exc, (TimeoutError, httpx.TimeoutException)):
        return True
    if isinstance(exc, genai_errors.ServerError):
        return True
    if code in (500, 502, 503, 504):
        return True
    if any(tok in lower for tok in ("deadline_exceeded", "timed out", "timeout", "unavailable", "high demand", "overloaded")):
        return True
    return False


def _handle_gemini_exception(
    exc: Exception,
    operation: str = "gemini_call",
    elapsed_s: float | None = None,
    model_name: str | None = None,
) -> GeminiServiceError:
    """Log raw Gemini status/latency/exception and turn it into a clear HTTP error."""
    err_text = str(exc)
    lower_text = err_text.lower()
    code = getattr(exc, "code", None)
    status_name = getattr(exc, "status", None)
    latency_str = f"{elapsed_s:.2f}s" if elapsed_s is not None else "n/a"
    active_model = model_name or settings.gemini_model

    logger.warning(
        "[Gemini %s FAILED] model=%s latency=%s exc_type=%s code=%s status=%s raw=%s",
        operation,
        active_model,
        latency_str,
        type(exc).__name__,
        code,
        status_name,
        err_text[:2000],
    )

    # 1. Explicit timeout / deadline exceeded -> 504 Gateway Timeout
    if (
        isinstance(exc, (TimeoutError, httpx.TimeoutException))
        or code == 504
        or "deadline_exceeded" in lower_text
        or "timed out" in lower_text
        or "timeout" in lower_text
    ):
        return GeminiServiceError(
            "Gemini timed out before finishing. Your draft is saved — please try again in a few seconds.",
            status_code=504,
        )

    # 2. Quota / rate limit -> 429 Too Many Requests
    if code == 429 or "resource_exhausted" in lower_text or "quota" in lower_text:
        return GeminiServiceError(
            "Gemini API quota or rate limit reached. Please wait a minute and try again, "
            "or check your Gemini API quota in Google AI Studio.",
            status_code=429,
        )

    # 3. Temporary high demand / overloaded -> 503 Service Unavailable
    if (
        code == 503
        or "unavailable" in lower_text
        or "high demand" in lower_text
        or "overloaded" in lower_text
    ):
        return GeminiServiceError(
            "Gemini is temporarily busy due to high demand. Your draft is saved — please try again shortly.",
            status_code=503,
        )

    # 4. Auth / invalid API key -> 502
    if isinstance(exc, genai_errors.APIError) and (
        code in (401, 403) or "api key" in lower_text or "permission" in lower_text
    ):
        return GeminiServiceError(
            "Gemini API key was rejected. Please check GEMINI_API_KEY in backend/.env.",
            status_code=502,
        )

    # 5. Model not found -> 502
    if isinstance(exc, genai_errors.APIError) and (code == 404 or "not found" in lower_text):
        return GeminiServiceError(
            f"Gemini model '{active_model}' was not found. "
            "Please check GEMINI_MODEL in backend/.env.",
            status_code=502,
        )

    return GeminiServiceError(
        "The AI service failed to respond right now. Your draft is saved — please try again in a moment.",
        status_code=502,
    )


def _generate_with_retry_and_fallback(
    *,
    operation: str,
    contents: str,
    config: types.GenerateContentConfig,
    timeout_ms: int | None = None,
    max_retries_per_model: int = 1,
) -> tuple[str, str, float]:
    """
    Call Gemini with:
    1. One short retry with backoff on transient 504/503/ServerError.
    2. Automatic fallback to GEMINI_FALLBACK_MODEL if the primary model fails
       with a transient 504/503/ServerError.

    Returns: (raw_json_text, model_used, elapsed_seconds)
    """
    candidate_models = settings.gemini_candidate_models
    effective_timeout = timeout_ms or settings.gemini_timeout_ms
    last_exc: Exception | None = None
    last_model = candidate_models[0]
    last_elapsed = 0.0

    for model_idx, model_name in enumerate(candidate_models):
        # Retry once on primary model; fallback models get 1 attempt to stay responsive
        attempts = (1 + max_retries_per_model) if model_idx == 0 else 1

        for attempt in range(1, attempts + 1):
            t0 = time.perf_counter()
            logger.info(
                "[Gemini %s START] model=%s attempt=%d/%d timeout_ms=%s prompt_chars=%d",
                operation,
                model_name,
                attempt,
                attempts,
                effective_timeout,
                len(contents),
            )
            try:
                client = _get_gemini_client(timeout_ms=effective_timeout)
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                elapsed = time.perf_counter() - t0
                raw_text = _extract_json_block(response.text or "")
                logger.info(
                    "[Gemini %s OK] model=%s latency=%.2fs response_chars=%d",
                    operation,
                    model_name,
                    elapsed,
                    len(raw_text),
                )
                return raw_text, model_name, elapsed
            except Exception as exc:
                elapsed = time.perf_counter() - t0
                last_exc = exc
                last_model = model_name
                last_elapsed = elapsed

                transient = _is_transient_error(exc)
                is_quota_error = (
                    getattr(exc, "code", None) == 429
                    or "resource_exhausted" in str(exc).lower()
                    or "quota" in str(exc).lower()
                )
                has_more_attempts = attempt < attempts
                has_fallback_model = model_idx + 1 < len(candidate_models)

                if transient and has_more_attempts:
                    logger.warning(
                        "[Gemini %s RETRY] model=%s attempt=%d latency=%.2fs exc_type=%s code=%s backoff=%.1fs",
                        operation,
                        model_name,
                        attempt,
                        elapsed,
                        type(exc).__name__,
                        getattr(exc, "code", None),
                        RETRY_BACKOFF_SECONDS,
                    )
                    time.sleep(RETRY_BACKOFF_SECONDS)
                    continue

                if (transient or is_quota_error) and has_fallback_model:
                    next_model = candidate_models[model_idx + 1]
                    logger.warning(
                        "[Gemini %s FALLBACK_MODEL] primary=%s failed (code=%s, latency=%.2fs) -> trying fallback=%s",
                        operation,
                        model_name,
                        getattr(exc, "code", None),
                        elapsed,
                        next_model,
                    )
                    break

                # Non-transient error (e.g. 429 quota, 401 bad key) or no fallbacks left
                raise _handle_gemini_exception(
                    exc,
                    operation=operation,
                    elapsed_s=elapsed,
                    model_name=model_name,
                ) from exc

    raise _handle_gemini_exception(
        last_exc or RuntimeError("Gemini request failed"),
        operation=operation,
        elapsed_s=last_elapsed,
        model_name=last_model,
    )


def generate_interview_questions(resume_text: str, role: str) -> list[str]:
    """
    Ask Gemini to generate 5 tailored interview questions based on the user's
    resume text and chosen target role, then validate the JSON with Pydantic.
    """
    trimmed_resume = (resume_text or "").strip()[:6000]

    prompt = f"""You are an experienced technical and behavioral interviewer.

Target role: {role}

Candidate's resume:
\"\"\"
{trimmed_resume}
\"\"\"

Generate exactly 5 tailored mock interview questions for this candidate applying for the role above.
Guidelines:
- Reference specific projects, skills, or experiences from their resume where relevant.
- Include a balanced mix of technical/role-specific questions and behavioral/problem-solving questions.
- Keep each question clear, concise, and realistic (1 to 2 sentences).
- Return ONLY JSON matching the requested schema with a list of exactly 5 strings.
"""

    raw_text, _model_used, elapsed = _generate_with_retry_and_fallback(
        operation="generate_questions",
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=GeneratedQuestions,
            temperature=0.7,
            max_output_tokens=500,
        ),
    )

    if not raw_text:
        raise GeminiServiceError(
            "Gemini returned an empty response. Please try again.",
            status_code=502,
        )

    try:
        validated = GeneratedQuestions.model_validate_json(raw_text)
    except ValidationError as exc:
        logger.warning(
            "[Gemini generate_questions VALIDATION_FAILED] latency=%.2fs raw=%s",
            elapsed,
            raw_text[:300],
        )
        raise GeminiServiceError(
            "Gemini returned an unexpected format instead of 5 questions. Please try again.",
            status_code=502,
        ) from exc

    return validated.questions


def evaluate_answer(
    role: str,
    resume_text: str,
    question_text: str,
    user_answer: str,
) -> AnswerEvaluation:
    """
    Score a candidate's typed answer with Gemini (with retry + fallback model
    on 504/ServerError) and validate the JSON with Pydantic.
    """
    resume_context = (resume_text or "").strip()[:2500] or "No resume text available."
    trimmed_answer = (user_answer or "").strip()[:4000]

    prompt = f"""You are a senior interviewer evaluating a mock interview answer. Be concise and direct.

Target role: {role}

Resume context:
\"\"\"
{resume_context}
\"\"\"

Question:
\"\"\"
{question_text}
\"\"\"

Candidate's answer:
\"\"\"
{trimmed_answer}
\"\"\"

Score each rubric as an integer from 0 to 10:
- relevance_score: Technical accuracy, directness, and groundedness in the candidate's resume/projects.
- depth_score: Engineering depth, concrete metrics, trade-offs, and edge cases.
- clarity_score: Structure, conciseness, and communication clarity.

Keep output compact:
- verdict: 1 short sentence.
- strengths: 2-3 concise bullets (max 12 words each).
- missing_points: 2-3 concise bullets (max 12 words each).
- sample_answer: 3-4 concise sentences tailored to the candidate's resume and role.

Return ONLY valid JSON matching the schema.
"""

    raw_text, _model_used, elapsed = _generate_with_retry_and_fallback(
        operation="evaluate_answer",
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=AnswerEvaluation,
            temperature=0.3,
            max_output_tokens=550,
        ),
    )

    if not raw_text:
        raise GeminiServiceError(
            "Gemini returned an empty scoring response. Your draft is saved — please try again.",
            status_code=502,
        )

    try:
        return AnswerEvaluation.model_validate_json(raw_text)
    except ValidationError as exc:
        logger.warning(
            "[Gemini evaluate_answer VALIDATION_FAILED] latency=%.2fs raw=%s",
            elapsed,
            raw_text[:300],
        )
        raise GeminiServiceError(
            "Gemini returned a malformed score response. Your draft is saved — please try again.",
            status_code=502,
        ) from exc


def _dedupe_items(items: list[str], limit: int = 4) -> list[str]:
    """Keep unique non-empty strings in order (case-insensitive)."""
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        cleaned = item.strip()
        key = cleaned.lower()
        if cleaned and key not in seen:
            seen.add(key)
            result.append(cleaned)
            if len(result) >= limit:
                break
    return result


def build_fallback_summary(questions: list[QuestionOut]) -> InterviewSummaryOut:
    """
    Build a deterministic interview summary directly from saved question scores
    and feedback. Used both on page reloads and as a safe fallback if Gemini fails.
    """
    answered = [
        q
        for q in questions
        if q.relevance_score is not None
        and q.depth_score is not None
        and q.clarity_score is not None
    ]

    if not answered:
        return InterviewSummaryOut(
            overall_score=0.0,
            answered_count=0,
            total_questions=len(questions),
            dimensions=DimensionBreakdown(
                relevance_avg=0.0,
                depth_avg=0.0,
                clarity_avg=0.0,
            ),
            top_strengths=["Complete at least one question to see strengths."],
            priority_study_topics=["Answer the interview questions to receive study recommendations."],
            overall_verdict="No scored answers yet.",
        )

    relevance_avg = round(sum(q.relevance_score for q in answered) / len(answered), 2)
    depth_avg = round(sum(q.depth_score for q in answered) / len(answered), 2)
    clarity_avg = round(sum(q.clarity_score for q in answered) / len(answered), 2)
    overall_score = round((relevance_avg + depth_avg + clarity_avg) / 3, 2)

    all_strengths: list[str] = []
    all_missing: list[str] = []
    for q in answered:
        if q.feedback_detail:
            all_strengths.extend(q.feedback_detail.strengths)
            all_missing.extend(q.feedback_detail.missing_points)

    top_strengths = _dedupe_items(all_strengths, limit=4) or [
        "Completed the mock interview and demonstrated clear engagement with the questions."
    ]
    priority_topics = _dedupe_items(all_missing, limit=4) or [
        "Continue practicing concise examples with measurable outcomes and trade-offs."
    ]

    if overall_score >= 8.0:
        verdict = "Strong interview performance overall with solid technical depth and clarity."
    elif overall_score >= 6.0:
        verdict = "Good foundation overall — adding deeper trade-offs and concrete metrics will elevate your answers."
    else:
        verdict = "Needs more focused preparation — review the missing points and sample answers below."

    return InterviewSummaryOut(
        overall_score=overall_score,
        answered_count=len(answered),
        total_questions=len(questions),
        dimensions=DimensionBreakdown(
            relevance_avg=relevance_avg,
            depth_avg=depth_avg,
            clarity_avg=clarity_avg,
        ),
        top_strengths=top_strengths,
        priority_study_topics=priority_topics,
        overall_verdict=verdict,
    )


def generate_interview_summary(role: str, questions: list[QuestionOut]) -> InterviewSummaryOut:
    """
    Compute exact numeric scores in Python, then ask Gemini to synthesize
    top strengths and priority study topics. Safely falls back to the
    deterministic summary if Gemini fails, times out, or returns malformed JSON.
    """
    base_summary = build_fallback_summary(questions)
    if base_summary.answered_count == 0:
        return base_summary

    qa_blocks: list[str] = []
    for q in questions:
        if q.answered_at is None:
            continue
        verdict = q.feedback_detail.verdict if q.feedback_detail else (q.feedback or "")
        missing = (
            "; ".join(q.feedback_detail.missing_points)
            if q.feedback_detail
            else ""
        )
        qa_blocks.append(
            f"Q{q.question_number}: {q.question_text}\n"
            f"Scores: relevance={q.relevance_score}/10, depth={q.depth_score}/10, clarity={q.clarity_score}/10\n"
            f"Verdict: {verdict}\n"
            f"Gaps: {missing}"
        )

    prompt = f"""Summarize this completed mock interview for the role: {role}. Be concise.

Scores: overall={base_summary.overall_score}/10, relevance={base_summary.dimensions.relevance_avg}/10, depth={base_summary.dimensions.depth_avg}/10, clarity={base_summary.dimensions.clarity_avg}/10.

Results:
{chr(10).join(qa_blocks)}

Return ONLY valid JSON with:
- overall_verdict: 1 short sentence on readiness for {role}.
- top_strengths: 2-3 concise bullets.
- priority_study_topics: 2-3 concise, actionable study topics.
"""

    try:
        raw_text, _model_used, _elapsed = _generate_with_retry_and_fallback(
            operation="generate_summary",
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=GeneratedSummaryAI,
                temperature=0.3,
                max_output_tokens=400,
            ),
            timeout_ms=min(settings.gemini_timeout_ms, 25000),
            max_retries_per_model=0,
        )
        if not raw_text:
            return base_summary
        ai_summary = GeneratedSummaryAI.model_validate_json(raw_text)
        return InterviewSummaryOut(
            overall_score=base_summary.overall_score,
            answered_count=base_summary.answered_count,
            total_questions=base_summary.total_questions,
            dimensions=base_summary.dimensions,
            top_strengths=ai_summary.top_strengths,
            priority_study_topics=ai_summary.priority_study_topics,
            overall_verdict=ai_summary.overall_verdict,
        )
    except Exception:
        # Safe fallback: never block interview completion if summary AI call fails or times out
        return base_summary
