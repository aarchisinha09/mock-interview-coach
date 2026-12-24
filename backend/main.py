"""
Main entry point for the AI Mock Interview Coach FastAPI backend.

Run locally with:
    uvicorn main:app --reload --port 8000
"""

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from auth import AuthenticatedUser, get_current_user
from config import settings
from routers import interviews, resumes

app = FastAPI(
    title="AI Mock Interview Coach API",
    version="0.1.0",
)

# Allow the Next.js frontend to call this backend from the browser
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register feature routers
app.include_router(resumes.router)
app.include_router(interviews.router)


@app.get("/health")
def health_check():
    """Public endpoint to check if the backend server is running and which model is loaded."""
    return {
        "status": "ok",
        "gemini_model": settings.gemini_model,
        "gemini_fallback_model": settings.gemini_fallback_model,
    }


@app.get("/me")
def get_me(current_user: AuthenticatedUser = Depends(get_current_user)):
    """
    Protected test endpoint.
    Requires a valid Supabase login token and returns the logged-in user's ID and email.
    """
    return {
        "user_id": current_user.id,
        "email": current_user.email,
    }


