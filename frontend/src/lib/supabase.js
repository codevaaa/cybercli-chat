import { transfer } from './desktopAuthStorage.js'
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

let supabase

if (supabaseUrl && supabaseAnonKey) {
  supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      autoRefreshToken: !transfer,
      ...(transfer && {storageKey: transfer.storageKey, storage: transfer.storage}),
      persistSession: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  })
} else {
  console.warn('[Supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Auth features will be disabled.')
  supabase = {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: async () => ({ error: new Error('Supabase not configured') }),
      signUp: async () => ({ error: new Error('Supabase not configured') }),
      signInWithOAuth: async () => ({ error: new Error('Account sign-in is not configured') }),
      signInWithOtp: async () => ({ error: new Error('Account sign-in is not configured') }),
      exchangeCodeForSession: async () => ({ error: new Error('Account sign-in is not configured') }),
      signOut: async () => ({}),
      resetPasswordForEmail: async () => ({ error: new Error('Supabase not configured') }),
    },
  }
}

export { supabase }
export default supabase
