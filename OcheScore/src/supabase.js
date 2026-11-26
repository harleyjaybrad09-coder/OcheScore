import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

// Authentication can be used independently of the unfinished database features.
export const supabaseConfigured = Boolean(url && key)
export const supabase = supabaseConfigured ? createClient(url, key) : null

// Keep live match/database features disabled until their schema and API are completed.
export const supabaseReady = supabaseConfigured && import.meta.env.VITE_USE_SUPABASE === 'true'
