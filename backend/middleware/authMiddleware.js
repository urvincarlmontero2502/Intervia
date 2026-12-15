import { supabase } from '../lib/supabase.js'

export async function requireAuth(req, res, next) {
  const authorization = req.get('authorization') ?? ''
  const match = authorization.match(/^Bearer\s+(\S+)$/i)
  if (!match) {
    return res.status(401).json({ success: false, message: 'A valid Bearer token is required' })
  }

  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser(match[1])
    if (authError?.status >= 500) throw authError
    if (authError || !user) {
      return res.status(401).json({ success: false, message: 'Your session is invalid or has expired. Please sign in again.' })
    }

    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('id, full_name, email, role, municipality, phone, created_at')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError) throw profileError
    if (!profile) {
      return res.status(403).json({ success: false, message: 'No Intervia profile is linked to this account' })
    }

    req.user = profile
    next()
  } catch (error) {
    next(error)
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to perform this action' })
    }
    next()
  }
}

export function requireSelf(paramName) {
  return (req, res, next) => {
    if (req.params[paramName] !== req.user.id) {
      return res.status(403).json({ success: false, message: 'You can only access your own account data' })
    }
    next()
  }
}
