/**
 * Helper function to call our Python FastAPI backend.
 *
 * What it does automatically on every request:
 * 1. Asks Supabase for the currently logged-in user's session token (JWT).
 * 2. Attaches that token as `Authorization: Bearer <token>`.
 * 3. Sends the HTTP request to FastAPI (`NEXT_PUBLIC_API_URL`).
 * 4. Converts the JSON response into a JavaScript object (like `response.json()` in Python's `requests`).
 */

import { supabase } from "./supabase";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export async function apiFetch(path, options = {}) {
  // 1. Get the current user's login session from Supabase
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("You are not logged in. Please log in first.");
  }

  // 2. Build request headers and attach the Bearer token
  const headers = {
    Authorization: `Bearer ${session.access_token}`,
    ...(options.headers || {}),
  };

  // If we are sending JSON (not a file upload like FormData), set Content-Type
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  // 3. Call the Python FastAPI backend
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  // 4. Parse the JSON response (if any)
  const data = await response.json().catch(() => ({}));

  // 5. If FastAPI returned an error status (4xx / 5xx), raise a clear Error
  if (!response.ok) {
    const message = data.detail || `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data;
}
