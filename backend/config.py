"""
Loads environment variables from backend/.env into a strongly typed Settings object.
Secrets stay in .env and are never hardcoded in Python files.
"""

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

# Always resolve .env relative to this file so it works from any working directory
ENV_PATH = Path(__file__).resolve().parent / ".env"


class Settings(BaseSettings):
    supabase_url: str
    supabase_anon_key: str
    gemini_api_key: str
    gemini_model: str = "gemini-3.6-flash"
    gemini_fallback_model: str = "gemini-3.5-flash-lite"
    gemini_timeout_seconds: int = 45
    # Comma-separated CORS origins (e.g., "http://localhost:3000,https://your-app.vercel.app")
    allowed_origins: str | None = None
    # Backward-compatible alias if FRONTEND_URL is set instead of ALLOWED_ORIGINS
    frontend_url: str = "http://localhost:3000"

    model_config = SettingsConfigDict(
        env_file=ENV_PATH,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def gemini_timeout_ms(self) -> int:
        """Return Gemini HTTP timeout in milliseconds for google-genai HttpOptions."""
        return max(5, self.gemini_timeout_seconds) * 1000

    @property
    def gemini_candidate_models(self) -> list[str]:
        """Ordered list of primary model followed by any comma-separated fallback models."""
        models = [self.gemini_model.strip()]
        for fb in self.gemini_fallback_model.split(","):
            cleaned = fb.strip()
            if cleaned and cleaned not in models:
                models.append(cleaned)
        return models

    @property
    def cors_origins(self) -> list[str]:
        """Read allowed CORS origins from ALLOWED_ORIGINS (or FRONTEND_URL fallback)."""
        raw = self.allowed_origins if self.allowed_origins else self.frontend_url
        origins = [
            origin.strip().rstrip("/")
            for origin in raw.split(",")
            if origin.strip()
        ]
        if not origins:
            origins = ["http://localhost:3000"]
        # During local dev, allow both port 3000 and fallback port 3001 (Next.js auto-fallback)
        if any("localhost" in o or "127.0.0.1" in o for o in origins):
            for dev_origin in (
                "http://localhost:3000",
                "http://localhost:3001",
                "http://127.0.0.1:3000",
                "http://127.0.0.1:3001",
            ):
                if dev_origin not in origins:
                    origins.append(dev_origin)
        return origins


settings = Settings()
