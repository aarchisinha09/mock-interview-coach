"""
Interview endpoints:
- GET  /interviews                                         -> List user's interviews (Dashboard & History)
- POST /interviews/start                                   -> Generate 5 AI questions from resume + role
- GET  /interviews/{interview_id}                          -> Fetch one interview, its 5 questions & summary
- POST /interviews/{interview_id}/questions/{q_id}/answer  -> Save & score a typed answer with Gemini
- POST /interviews/{interview_id}/finish                   -> Mark interview completed & generate summary
"""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import ValidationError

from auth import AuthenticatedUser, get_current_user
from schemas import (
    AnswerSubmissionResponse,
    FeedbackDetail,
    InterviewDetailOut,
    InterviewListItem,
    QuestionOut,
    StartInterviewRequest,
    SubmitAnswerRequest,
)
from services.gemini_service import (
    GeminiServiceError,
    build_fallback_summary,
    evaluate_answer,
    generate_interview_questions,
    generate_interview_summary,
)
from services.supabase_client import get_user_supabase_client

router = APIRouter(prefix="/interviews", tags=["interviews"])


def _parse_feedback(raw_feedback: str | None) -> tuple[str | None, FeedbackDetail | None]:
    """
    Parse structured JSON feedback stored in `interview_questions.feedback`.
    Stays backward-compatible if an older row contains plain text.
    """
    if not raw_feedback:
        return None, None
    try:
        detail = FeedbackDetail.model_validate_json(raw_feedback)
        return detail.verdict, detail
    except ValidationError:
        return raw_feedback, None


def _to_question_out(row: dict) -> QuestionOut:
    rel = row.get("relevance_score")
    dep = row.get("depth_score")
    cla = row.get("clarity_score")
    avg = (
        round((rel + dep + cla) / 3, 2)
        if rel is not None and dep is not None and cla is not None
        else None
    )
    verdict_or_raw, detail = _parse_feedback(row.get("feedback"))

    return QuestionOut(
        id=str(row["id"]),
        question_number=row["question_number"],
        question_text=row["question_text"],
        user_answer=row.get("user_answer"),
        relevance_score=rel,
        depth_score=dep,
        clarity_score=cla,
        average_score=avg,
        feedback=verdict_or_raw,
        feedback_detail=detail,
        answered_at=row.get("answered_at"),
    )


def _compute_metrics(questions: list[QuestionOut]) -> tuple[int, float | None, datetime | None]:
    """Return (answered_count, overall_score, latest_answered_at)."""
    scored = [q for q in questions if q.average_score is not None]
    answered_count = len(scored)
    overall_score = (
        round(sum(q.average_score for q in scored) / answered_count, 2)
        if answered_count > 0
        else None
    )
    answered_times = [q.answered_at for q in questions if q.answered_at is not None]
    latest_answered_at = max(answered_times) if answered_times else None
    return answered_count, overall_score, latest_answered_at


@router.get("", response_model=list[InterviewListItem])
def list_interviews(current_user: AuthenticatedUser = Depends(get_current_user)):
    """List all interviews for the logged-in user (newest first)."""
    supabase = get_user_supabase_client(current_user.access_token)

    interviews_res = (
        supabase.table("interviews")
        .select("id, role, status, overall_score, created_at")
        .order("created_at", desc=True)
        .execute()
    )
    interviews_data = interviews_res.data or []
    if not interviews_data:
        return []

    interview_ids = [row["id"] for row in interviews_data]
    questions_res = (
        supabase.table("interview_questions")
        .select("interview_id, answered_at")
        .in_("interview_id", interview_ids)
        .execute()
    )

    # Group question progress by interview_id
    counts_by_id: dict[str, dict] = {}
    for q in questions_res.data or []:
        iid = str(q["interview_id"])
        entry = counts_by_id.setdefault(iid, {"total": 0, "answered": 0, "latest": None})
        entry["total"] += 1
        if q.get("answered_at"):
            entry["answered"] += 1
            ts = q["answered_at"]
            if entry["latest"] is None or str(ts) > str(entry["latest"]):
                entry["latest"] = ts

    items: list[InterviewListItem] = []
    for row in interviews_data:
        iid = str(row["id"])
        stats = counts_by_id.get(iid, {"total": 5, "answered": 0, "latest": None})
        completed_at = stats["latest"] if row["status"] == "completed" else None
        items.append(
            InterviewListItem(
                id=iid,
                role=row["role"],
                status=row["status"],
                overall_score=float(row["overall_score"]) if row.get("overall_score") is not None else None,
                answered_count=stats["answered"],
                total_questions=stats["total"],
                created_at=row["created_at"],
                completed_at=completed_at,
            )
        )

    return items


@router.post("/start", response_model=InterviewDetailOut, status_code=status.HTTP_201_CREATED)
def start_interview(
    payload: StartInterviewRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """Create a new mock interview with 5 Gemini-generated questions."""
    supabase = get_user_supabase_client(current_user.access_token)

    # 1. Load the selected resume (RLS guarantees it belongs to this user)
    resume_res = (
        supabase.table("resumes")
        .select("id, extracted_text")
        .eq("id", payload.resume_id)
        .execute()
    )
    if not resume_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Selected resume was not found. Please upload a resume first.",
        )

    resume_text = resume_res.data[0]["extracted_text"]

    # 2. Ask Gemini for 5 tailored questions (validated with Pydantic)
    try:
        questions = generate_interview_questions(resume_text=resume_text, role=payload.role)
    except GeminiServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)

    # 3. Save the interview session in `interviews`
    interview_res = (
        supabase.table("interviews")
        .insert(
            {
                "user_id": current_user.id,
                "resume_id": payload.resume_id,
                "role": payload.role,
                "status": "in_progress",
            }
        )
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save the interview session. Please try again.",
        )

    interview = interview_res.data[0]
    interview_id = interview["id"]

    # 4. Save all 5 questions in `interview_questions`
    question_rows = [
        {
            "interview_id": interview_id,
            "user_id": current_user.id,
            "question_number": idx,
            "question_text": q_text,
        }
        for idx, q_text in enumerate(questions, start=1)
    ]

    questions_res = supabase.table("interview_questions").insert(question_rows).execute()
    saved_questions = sorted(
        questions_res.data or [],
        key=lambda row: row["question_number"],
    )

    return InterviewDetailOut(
        id=str(interview["id"]),
        resume_id=str(interview["resume_id"]) if interview.get("resume_id") else None,
        role=interview["role"],
        status=interview["status"],
        overall_score=interview.get("overall_score"),
        created_at=interview["created_at"],
        completed_at=None,
        questions=[_to_question_out(row) for row in saved_questions],
        summary=None,
    )


@router.get("/{interview_id}", response_model=InterviewDetailOut)
def get_interview(
    interview_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """Fetch a single interview session, its 5 questions, and summary if completed."""
    supabase = get_user_supabase_client(current_user.access_token)

    interview_res = (
        supabase.table("interviews")
        .select("*")
        .eq("id", interview_id)
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview not found.",
        )

    interview = interview_res.data[0]

    questions_res = (
        supabase.table("interview_questions")
        .select("*")
        .eq("interview_id", interview_id)
        .order("question_number")
        .execute()
    )
    questions = [_to_question_out(row) for row in (questions_res.data or [])]
    _, computed_overall, latest_answered_at = _compute_metrics(questions)

    is_completed = interview["status"] == "completed"
    summary = build_fallback_summary(questions) if is_completed else None
    overall_score = (
        float(interview["overall_score"])
        if interview.get("overall_score") is not None
        else computed_overall
    )

    return InterviewDetailOut(
        id=str(interview["id"]),
        resume_id=str(interview["resume_id"]) if interview.get("resume_id") else None,
        role=interview["role"],
        status=interview["status"],
        overall_score=overall_score,
        created_at=interview["created_at"],
        completed_at=latest_answered_at if is_completed else None,
        questions=questions,
        summary=summary,
    )


@router.post(
    "/{interview_id}/questions/{question_id}/answer",
    response_model=AnswerSubmissionResponse,
)
def submit_answer(
    interview_id: str,
    question_id: str,
    payload: SubmitAnswerRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """Save a typed answer, score it with Gemini, and update interview progress."""
    supabase = get_user_supabase_client(current_user.access_token)

    # 1. Verify interview exists (RLS ensures ownership)
    interview_res = (
        supabase.table("interviews")
        .select("*")
        .eq("id", interview_id)
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview not found.",
        )
    interview = interview_res.data[0]

    if interview["status"] == "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This interview is already completed and cannot be edited.",
        )

    # 2. Verify question belongs to this interview and is not already answered
    question_res = (
        supabase.table("interview_questions")
        .select("*")
        .eq("id", question_id)
        .eq("interview_id", interview_id)
        .execute()
    )
    if not question_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Question not found in this interview.",
        )
    question_row = question_res.data[0]

    if question_row.get("answered_at") is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This question has already been answered and scored.",
        )

    # 3. Load resume text (if still available) so Gemini can ground its feedback
    resume_text = ""
    if interview.get("resume_id"):
        resume_res = (
            supabase.table("resumes")
            .select("extracted_text")
            .eq("id", interview["resume_id"])
            .execute()
        )
        if resume_res.data:
            resume_text = resume_res.data[0].get("extracted_text") or ""

    # 4. Call Gemini to score the answer (validated with Pydantic)
    try:
        evaluation = evaluate_answer(
            role=interview["role"],
            resume_text=resume_text,
            question_text=question_row["question_text"],
            user_answer=payload.answer,
        )
    except GeminiServiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)

    # 5. Persist answer, 3 rubric scores, structured JSON feedback, and timestamp
    feedback_json = FeedbackDetail(
        verdict=evaluation.verdict,
        strengths=evaluation.strengths,
        missing_points=evaluation.missing_points,
        sample_answer=evaluation.sample_answer,
    ).model_dump_json()

    answered_at = datetime.now(timezone.utc).isoformat()

    updated_q_res = (
        supabase.table("interview_questions")
        .update(
            {
                "user_answer": payload.answer,
                "relevance_score": evaluation.relevance_score,
                "depth_score": evaluation.depth_score,
                "clarity_score": evaluation.clarity_score,
                "feedback": feedback_json,
                "answered_at": answered_at,
            }
        )
        .eq("id", question_id)
        .eq("interview_id", interview_id)
        .execute()
    )
    if not updated_q_res.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to save your answer and score. Please try again.",
        )

    updated_question = _to_question_out(updated_q_res.data[0])

    # 6. Check all questions in this interview to update overall_score & status
    all_q_res = (
        supabase.table("interview_questions")
        .select("*")
        .eq("interview_id", interview_id)
        .order("question_number")
        .execute()
    )
    all_questions = [_to_question_out(row) for row in (all_q_res.data or [])]
    answered_count, overall_score, _ = _compute_metrics(all_questions)

    new_status = (
        "completed"
        if len(all_questions) > 0 and answered_count == len(all_questions)
        else "in_progress"
    )

    supabase.table("interviews").update(
        {
            "status": new_status,
            "overall_score": overall_score,
        }
    ).eq("id", interview_id).execute()

    summary = (
        generate_interview_summary(role=interview["role"], questions=all_questions)
        if new_status == "completed"
        else None
    )

    return AnswerSubmissionResponse(
        question=updated_question,
        interview_status=new_status,
        overall_score=overall_score,
        answered_count=answered_count,
        summary=summary,
    )


@router.post("/{interview_id}/finish", response_model=InterviewDetailOut)
def finish_interview(
    interview_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Finalize an interview (In Progress -> Completed), save its final overall score,
    and generate an overall summary report.
    """
    supabase = get_user_supabase_client(current_user.access_token)

    interview_res = (
        supabase.table("interviews")
        .select("*")
        .eq("id", interview_id)
        .execute()
    )
    if not interview_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Interview not found.",
        )
    interview = interview_res.data[0]

    questions_res = (
        supabase.table("interview_questions")
        .select("*")
        .eq("interview_id", interview_id)
        .order("question_number")
        .execute()
    )
    questions = [_to_question_out(row) for row in (questions_res.data or [])]
    answered_count, overall_score, latest_answered_at = _compute_metrics(questions)

    if answered_count == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please answer and score at least one question before finishing the interview.",
        )

    # Persist completed status & final score
    supabase.table("interviews").update(
        {
            "status": "completed",
            "overall_score": overall_score,
        }
    ).eq("id", interview_id).execute()

    summary = generate_interview_summary(role=interview["role"], questions=questions)

    return InterviewDetailOut(
        id=str(interview["id"]),
        resume_id=str(interview["resume_id"]) if interview.get("resume_id") else None,
        role=interview["role"],
        status="completed",
        overall_score=overall_score,
        created_at=interview["created_at"],
        completed_at=latest_answered_at,
        questions=questions,
        summary=summary,
    )
