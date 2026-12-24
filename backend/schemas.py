"""
Pydantic models used for validating API inputs/outputs and AI JSON responses.
"""

from datetime import datetime
from pydantic import BaseModel, Field, field_validator


class ResumeOut(BaseModel):
    """Resume summary returned to the frontend."""

    id: str
    file_name: str
    created_at: datetime
    text_preview: str


# --- AI JSON validation models ---

class GeneratedQuestions(BaseModel):
    """Validates that Gemini returns exactly 5 non-empty interview questions."""

    questions: list[str] = Field(..., min_length=5, max_length=5)

    @field_validator("questions")
    @classmethod
    def check_non_empty(cls, value: list[str]) -> list[str]:
        cleaned = [q.strip() for q in value if q and q.strip()]
        if len(cleaned) != 5:
            raise ValueError("AI must return exactly 5 non-empty questions.")
        return cleaned


class AnswerEvaluation(BaseModel):
    """Validates Gemini's concise structured JSON score and feedback for one answer."""

    relevance_score: int = Field(..., ge=0, le=10, description="0-10 technical accuracy & resume relevance")
    depth_score: int = Field(..., ge=0, le=10, description="0-10 depth, metrics, trade-offs & edge cases")
    clarity_score: int = Field(..., ge=0, le=10, description="0-10 clarity & structure")
    verdict: str = Field(..., min_length=5, description="1 short sentence verdict")
    strengths: list[str] = Field(..., min_length=1, max_length=3, description="2-3 short bullets")
    missing_points: list[str] = Field(..., min_length=1, max_length=3, description="2-3 short bullets")
    sample_answer: str = Field(..., min_length=20, description="Concise 3-4 sentence improved answer")

    @field_validator("verdict", "sample_answer")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Text field cannot be empty.")
        return cleaned

    @field_validator("strengths", "missing_points")
    @classmethod
    def clean_bullets(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item and item.strip()]
        if not cleaned:
            raise ValueError("List must contain at least one non-empty item.")
        return cleaned


class GeneratedSummaryAI(BaseModel):
    """Validates Gemini's high-level summary across an entire interview."""

    overall_verdict: str = Field(..., min_length=5)
    top_strengths: list[str] = Field(..., min_length=1, max_length=5)
    priority_study_topics: list[str] = Field(..., min_length=1, max_length=5)

    @field_validator("overall_verdict")
    @classmethod
    def strip_verdict(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("overall_verdict cannot be empty.")
        return cleaned

    @field_validator("top_strengths", "priority_study_topics")
    @classmethod
    def clean_summary_lists(cls, value: list[str]) -> list[str]:
        cleaned = [item.strip() for item in value if item and item.strip()]
        if not cleaned:
            raise ValueError("Summary list must contain at least one item.")
        return cleaned


# --- Interview API models ---

class StartInterviewRequest(BaseModel):
    """Request body for starting a new mock interview."""

    resume_id: str
    role: str = Field(..., min_length=2, max_length=120)

    @field_validator("role")
    @classmethod
    def clean_role(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Please enter a valid role name.")
        return cleaned


class SubmitAnswerRequest(BaseModel):
    """Request body for submitting a candidate's typed answer."""

    answer: str = Field(..., min_length=5, max_length=8000)

    @field_validator("answer")
    @classmethod
    def clean_answer(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Please write a slightly longer answer (at least 5 characters).")
        return cleaned


class FeedbackDetail(BaseModel):
    """Structured feedback stored in and parsed from `interview_questions.feedback`."""

    verdict: str
    strengths: list[str]
    missing_points: list[str]
    sample_answer: str


class QuestionOut(BaseModel):
    """Single interview question (plus answer & scores once answered)."""

    id: str
    question_number: int
    question_text: str
    user_answer: str | None = None
    relevance_score: int | None = None
    depth_score: int | None = None
    clarity_score: int | None = None
    average_score: float | None = None
    feedback: str | None = None
    feedback_detail: FeedbackDetail | None = None
    answered_at: datetime | None = None


class DimensionBreakdown(BaseModel):
    """Average score (out of 10) for each rubric dimension."""

    relevance_avg: float
    depth_avg: float
    clarity_avg: float


class InterviewSummaryOut(BaseModel):
    """Overall interview summary report."""

    overall_score: float
    answered_count: int
    total_questions: int
    dimensions: DimensionBreakdown
    top_strengths: list[str]
    priority_study_topics: list[str]
    overall_verdict: str


class InterviewListItem(BaseModel):
    """Compact interview item for Dashboard & History lists."""

    id: str
    role: str
    status: str
    overall_score: float | None = None
    answered_count: int
    total_questions: int
    created_at: datetime
    completed_at: datetime | None = None


class InterviewDetailOut(BaseModel):
    """Full interview session including its 5 questions and optional summary."""

    id: str
    resume_id: str | None = None
    role: str
    status: str
    overall_score: float | None = None
    created_at: datetime
    completed_at: datetime | None = None
    questions: list[QuestionOut]
    summary: InterviewSummaryOut | None = None


class AnswerSubmissionResponse(BaseModel):
    """Response returned immediately after scoring one question."""

    question: QuestionOut
    interview_status: str
    overall_score: float | None = None
    answered_count: int
    summary: InterviewSummaryOut | None = None
