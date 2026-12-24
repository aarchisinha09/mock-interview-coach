"""
Resume endpoints:
- POST   /resumes/upload      -> Upload a PDF, extract text, save to Supabase Storage & DB
- GET    /resumes             -> List the logged-in user's uploaded resumes
- DELETE /resumes/{resume_id} -> Delete a resume from Storage & DB
"""

import uuid
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from auth import AuthenticatedUser, get_current_user
from schemas import ResumeOut
from services.pdf_parser import extract_text_from_pdf
from services.supabase_client import get_user_supabase_client

router = APIRouter(prefix="/resumes", tags=["resumes"])

MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB


def _to_resume_out(row: dict) -> ResumeOut:
    """Convert a Supabase `resumes` table row into a ResumeOut response."""
    extracted = row.get("extracted_text") or ""
    preview = extracted[:200] + ("..." if len(extracted) > 200 else "")
    return ResumeOut(
        id=str(row["id"]),
        file_name=row["file_name"],
        created_at=row["created_at"],
        text_preview=preview,
    )


@router.post("/upload", response_model=ResumeOut, status_code=status.HTTP_201_CREATED)
async def upload_resume(
    file: UploadFile = File(...),
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """Upload a PDF resume, extract its text, and store both in Supabase."""
    # 1. Check filename & file type
    file_name = file.filename or "resume.pdf"
    if not file_name.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PDF files (.pdf) are allowed.",
        )

    # 2. Read bytes and enforce size limit
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The uploaded file is empty.",
        )
    if len(file_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="PDF file is too large. Maximum allowed size is 5 MB.",
        )

    # 3. Extract plain text from the PDF using Python
    try:
        extracted_text = extract_text_from_pdf(file_bytes)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )

    # 4. Upload PDF to private Supabase Storage bucket under <user_id>/<uuid>.pdf
    #    (Matches our Storage RLS policy!)
    supabase = get_user_supabase_client(current_user.access_token)
    storage_path = f"{current_user.id}/{uuid.uuid4()}.pdf"

    try:
        supabase.storage.from_("resumes").upload(
            path=storage_path,
            file=file_bytes,
            file_options={"content-type": "application/pdf"},
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to upload PDF to storage: {exc}",
        )

    # 5. Save resume metadata + extracted text in the `resumes` table
    try:
        result = (
            supabase.table("resumes")
            .insert(
                {
                    "user_id": current_user.id,
                    "file_name": file_name,
                    "file_path": storage_path,
                    "extracted_text": extracted_text,
                }
            )
            .execute()
        )
    except Exception as exc:
        # Clean up the uploaded storage file if the database insert fails
        try:
            supabase.storage.from_("resumes").remove([storage_path])
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save resume record: {exc}",
        )

    if not result.data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Resume was not saved. Please try again.",
        )

    return _to_resume_out(result.data[0])


@router.get("", response_model=list[ResumeOut])
def list_resumes(current_user: AuthenticatedUser = Depends(get_current_user)):
    """Return all resumes uploaded by the currently logged-in user (newest first)."""
    supabase = get_user_supabase_client(current_user.access_token)
    result = (
        supabase.table("resumes")
        .select("id, file_name, created_at, extracted_text")
        .order("created_at", desc=True)
        .execute()
    )
    return [_to_resume_out(row) for row in (result.data or [])]


@router.delete("/{resume_id}")
def delete_resume(
    resume_id: str,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """Delete one of the logged-in user's resumes from Storage and the database."""
    supabase = get_user_supabase_client(current_user.access_token)

    # Find the resume first (RLS ensures the user can only find their own resume)
    existing = (
        supabase.table("resumes")
        .select("id, file_path")
        .eq("id", resume_id)
        .execute()
    )
    if not existing.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Resume not found.",
        )

    file_path = existing.data[0]["file_path"]

    # Delete from Storage (ignore if already missing)
    try:
        supabase.storage.from_("resumes").remove([file_path])
    except Exception:
        pass

    # Delete from database
    supabase.table("resumes").delete().eq("id", resume_id).execute()

    return {"deleted": True}
