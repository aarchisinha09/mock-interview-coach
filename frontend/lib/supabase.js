/**
 * Supabase browser client (used ONLY for authentication: sign up, log in, log out).
 *
 * Python analogy:
 * Think of `process.env.NEXT_PUBLIC_...` like `os.getenv(...)` in Python.
 * In Next.js, any variable starting with `NEXT_PUBLIC_` is safe to use in browser code.
 */

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
