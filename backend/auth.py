"""
Authentication dependency for FastAPI.

Every protected endpoint uses `Depends(get_current_user)` so that:
1. The request MUST include an `Authorization: Bearer <supabase_access_token>` header.
2. We verify that token with Supabase on every single request.
3. If the token is missing, fake, or expired, FastAPI immediately returns 401 Unauthorized.
"""

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from services.supabase_client import get_supabase_client

# Reads the "Authorization: Bearer <token>" header automatically
bearer_scheme = HTTPBearer(auto_error=False)


class AuthenticatedUser(BaseModel):
    """Information about the currently logged-in user."""

    id: str
    email: str | None = None
    access_token: str


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedUser:
    """Verify the Supabase JWT token and return the authenticated user."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing login token. Please log in first.",
        )

    token = credentials.credentials

    try:
        supabase = get_supabase_client()
        response = supabase.auth.get_user(token)
        user = response.user
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired login token. Please log in again.",
        )

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired login token. Please log in again.",
        )

    return AuthenticatedUser(
        id=str(user.id),
        email=user.email,
        access_token=token,
    )
