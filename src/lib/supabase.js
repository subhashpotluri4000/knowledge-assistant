import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !key) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env (local) or set them in Vercel.'
  )
}

// Only the publishable key lives in the browser. Row-level security in the
// database decides what each signed-in user can see.
export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true },
})

// Sign out this device first (instant, works offline), then the server revokes
// this session in the background. A failed network call can't keep anyone signed in.
export async function signOut() {
  await supabase.auth.signOut({ scope: 'local' })
}
