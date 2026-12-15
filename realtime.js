(() => {
  const { INTERVIA_SUPABASE_URL: supabaseUrl, INTERVIA_SUPABASE_ANON_KEY: anonKey } = window
  if (!supabaseUrl || !anonKey || !window.supabase?.createClient) {
    console.error('Supabase Realtime is not configured. Set the Supabase URL and anon key in frontend-config.js.')
    return
  }

  const client = window.supabase.createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: true, persistSession: false, detectSessionInUrl: false },
  })
  let activeUserId = null
  let authStateSubscription = null

  async function initializeSession(session, userId) {
    if (activeUserId === userId) return
    if (!session?.token || !session?.refreshToken) {
      throw new Error('A valid Supabase Auth session is required')
    }

    const { data, error } = await client.auth.setSession({
      access_token: session.token,
      refresh_token: session.refreshToken,
    })
    if (error) throw error
    activeUserId = userId

    const storeSession = (refreshedSession) => {
      if (!refreshedSession?.access_token) return
      const storedSession = window.InterviaAPI.getSession()
      if (storedSession?.user?.id === activeUserId) {
        window.InterviaAPI.setSession({
          ...storedSession,
          token: refreshedSession.access_token,
          refreshToken: refreshedSession.refresh_token,
          expiresAt: refreshedSession.expires_at,
        })
      }
    }

    storeSession(data.session)
    authStateSubscription = client.auth.onAuthStateChange((_event, refreshedSession) => {
      storeSession(refreshedSession)
    })
  }

  window.InterviaRealtime = {
    initializeSession,

    async watchCustomerOrders(session, customerId, onUpdate) {
      await initializeSession(session, customerId)

      const channel = client
        .channel(`customer-orders:${customerId}`)
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
          filter: `customer_id=eq.${customerId}`,
        }, (payload) => onUpdate(payload.new))
        .subscribe((status, error) => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.error('Supabase Realtime order subscription failed:', error || status)
          }
        })

      return async () => {
        await client.removeChannel(channel)
        if (authStateSubscription) {
          authStateSubscription.data.subscription.unsubscribe()
          authStateSubscription = null
        }
        activeUserId = null
        await client.auth.signOut({ scope: 'local' })
      }
    },
  }
})()
