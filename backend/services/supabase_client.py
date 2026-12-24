"""
Helper functions to create Supabase clients.

Important security design:
- We use the public/anon key + the logged-in user's JWT access token.
- That way, Supabase Row Level Security (RLS) is enforced on EVERY database
  query and Storage request made by this backend.
"""

from supabase import Client, ClientOptions, create_client
from config import settings


def get_supabase_client() -> Client:
    """Create a base Supabase client (used for verifying login tokens)."""
    return create_client(settings.supabase_url, settings.supabase_anon_key)


def get_user_supabase_client(access_token: str) -> Client:
    """
    Create a Supabase client scoped to a specific logged-in user.
    Passing the user's Bearer token ensures Postgres RLS and Storage policies
    only allow access to that user's own rows and files.
    """
    options = ClientOptions(
        headers={"Authorization": f"Bearer {access_token}"}
    )
    client = create_client(
        settings.supabase_url,
        settings.supabase_anon_key,
        options=options,
    )
    client.postgrest.auth(access_token)
    return client
