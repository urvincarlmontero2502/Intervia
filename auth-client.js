(() => {
  const callbackParams = new URLSearchParams(window.location.search)
  const isOAuthCallback = callbackParams.has('code')
    || callbackParams.has('error')
    || window.location.hash.includes('access_token=')
  const supabaseUrl = window.INTERVIA_SUPABASE_URL
  const anonKey = window.INTERVIA_SUPABASE_ANON_KEY

  window.InterviaAuth = {
    isOAuthCallback: () => isOAuthCallback,
    async getSession() {
      if (!window.InterviaSupabaseClient) {
        throw new Error('Social sign-in is not configured. Set the Supabase URL and anon key in frontend-config.js.')
      }
      const { data, error } = await window.InterviaSupabaseClient.auth.getSession()
      if (error) throw error
      return data.session
    },
    async signInWithProvider(provider) {
      if (!['google', 'facebook'].includes(provider)) {
        throw new Error('This social sign-in provider is not supported.')
      }
      if (!window.InterviaSupabaseClient) {
        throw new Error('Social sign-in is not configured. Set the Supabase URL and anon key in frontend-config.js.')
      }
      const redirectTo = new URL('index.html', window.location.href).toString()
      const { error } = await window.InterviaSupabaseClient.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          ...(provider === 'google' ? { queryParams: { prompt: 'select_account' } } : {}),
        },
      })
      if (error) throw error
    },
  }

  if (!supabaseUrl || !anonKey || !window.supabase?.createClient) {
    console.error('Social sign-in requires the Supabase URL, anon key, and Supabase JS client.')
    return
  }

  window.InterviaSupabaseClient = window.supabase.createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
  })
})()
