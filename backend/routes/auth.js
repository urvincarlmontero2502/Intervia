import { randomUUID } from 'node:crypto'
import express, { Router } from 'express'
import { supabase, createAuthClient, asyncRoute } from '../lib/supabase.js'
import {
  getRegistrationIdentity,
  USERNAME_PATTERN,
  usernameAuthEmail,
} from '../lib/usernameAuth.js'
import { registrationSchema, validatePayload } from '../middleware/validatePayload.js'
import { requireAuth, requireSelf } from '../middleware/authMiddleware.js'
import {
  getOwnedProfileImagePath,
  getProductImageFormat,
  PRODUCT_IMAGE_BUCKET,
} from '../lib/productImages.js'

const router = Router()
const PROFILE_COLUMNS = 'id, full_name, email, role, municipality, phone, created_at'
const PROFILE_COLUMNS_WITH_USERNAME = `${PROFILE_COLUMNS}, username`
const PROFILE_COLUMNS_WITH_AVATAR = `${PROFILE_COLUMNS_WITH_USERNAME}, avatar_url`

async function selectProfile(id, allowMissing = false) {
  const withOptionalColumnsQuery = supabase
    .from('users')
    .select(PROFILE_COLUMNS_WITH_AVATAR)
    .eq('id', id)
  const withOptionalColumns = await (allowMissing
    ? withOptionalColumnsQuery.maybeSingle()
    : withOptionalColumnsQuery.single())
  const missingOptionalColumn = withOptionalColumns.error?.code === '42703'
    && ['avatar_url', 'username'].some((column) => withOptionalColumns.error.message.includes(column))
  if (!missingOptionalColumn) return withOptionalColumns

  const profileQuery = supabase
    .from('users')
    .select(PROFILE_COLUMNS)
    .eq('id', id)
  return allowMissing ? profileQuery.maybeSingle() : profileQuery.single()
}

async function removeOwnedProfileImage(imageUrl, ownerId) {
  const path = getOwnedProfileImagePath(imageUrl, ownerId)
  if (!path) return null

  try {
    const { error } = await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([path])
    if (error) throw error
    return null
  } catch (error) {
    console.error('Could not remove the previous profile image from Supabase Storage', error)
    return 'Your profile photo changed, but the previous photo could not be removed from storage.'
  }
}

function sessionResponse(session, user) {
  return {
    token: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at,
    user,
  }
}

router.post(
  '/register',
  validatePayload(registrationSchema),
  asyncRoute(async (req, res) => {
    const identity = getRegistrationIdentity(req.body.email, req.body.username)
    if (!identity) {
      return res.status(400).json({ success: false, message: 'Provide either an email address or a username' })
    }
    const { email = '', username = '' } = identity

    const userMetadata = {
      full_name: req.body.full_name.trim(),
      role: req.body.role,
      municipality: req.body.municipality?.trim() || 'Agusan del Norte',
      phone: req.body.phone?.trim() || '',
      ...(username ? { username } : {}),
    }

    if (username) {
      const { error: schemaError } = await supabase.from('users').select('username').limit(0)
      if (schemaError) {
        console.error('Username sign-up schema check failed', schemaError)
        return res.status(503).json({
          success: false,
          message: 'Username sign-up needs the latest Supabase migration. Apply supabase/migrations/20261216140500_username_auth.sql and try again.',
        })
      }

      const { data: created, error: createError } = await supabase.auth.admin.createUser({
        email: usernameAuthEmail(username),
        password: req.body.password,
        email_confirm: true,
        user_metadata: userMetadata,
      })
      if (createError) {
        const status = createError.code === 'email_exists' || createError.code === '23505' ? 409 : 400
        return res.status(status).json({
          success: false,
          message: status === 409 ? 'That username is already taken' : createError.message,
        })
      }
      if (!created.user) return res.status(500).json({ success: false, message: 'Supabase Auth did not return the new user' })

      const { data: sessionData, error: signInError } = await createAuthClient().auth.signInWithPassword({
        email: usernameAuthEmail(username),
        password: req.body.password,
      })
      if (signInError || !sessionData.session || !sessionData.user) {
        const { error: cleanupError } = await supabase.auth.admin.deleteUser(created.user.id)
        if (cleanupError) console.error('Could not remove a username account after sign-in failed', cleanupError)
        return res.status(500).json({ success: false, message: 'Account was created but could not be signed in. Please try again.' })
      }

      const { data: profile, error: profileError } = await selectProfile(created.user.id)
      if (profileError) {
        const { error: cleanupError } = await supabase.auth.admin.deleteUser(created.user.id)
        if (cleanupError) console.error('Could not remove a username account after profile loading failed', cleanupError)
        return res.status(500).json({ success: false, message: profileError.message })
      }

      return res.status(201).json({ success: true, ...sessionResponse(sessionData.session, profile) })
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address or choose a username' })
    }

    const { data, error } = await createAuthClient().auth.signUp({
      email,
      password: req.body.password,
      options: { data: userMetadata },
    })
    if (error) {
      const status = /already registered|already been registered/i.test(error.message) ? 409 : 400
      return res.status(status).json({ success: false, message: error.message })
    }
    if (!data.user) return res.status(500).json({ success: false, message: 'Supabase Auth did not return the new user' })
    if (data.user.identities?.length === 0) {
      return res.status(409).json({ success: false, message: 'An account already exists for this email address' })
    }

    const { data: profile, error: profileError } = await selectProfile(data.user.id)
    if (profileError) return res.status(500).json({ success: false, message: profileError.message })

    if (!data.session) {
      return res.status(201).json({
        success: true,
        requiresEmailConfirmation: true,
        message: 'Account created. Check your email to confirm your account before signing in.',
        user: profile,
      })
    }

    res.status(201).json({ success: true, ...sessionResponse(data.session, profile) })
  }),
)

router.post(
  '/login',
  validatePayload({
    email: { type: 'string' },
    identifier: { type: 'string' },
    password: { type: 'string', required: true },
  }),
  asyncRoute(async (req, res) => {
    const identifier = String(req.body.identifier ?? req.body.email ?? '').trim().toLowerCase()
    if (!identifier) return res.status(400).json({ success: false, message: 'Enter your email or username' })

    const isEmail = identifier.includes('@')
    if (!isEmail && !USERNAME_PATTERN.test(identifier)) {
      return res.status(401).json({ success: false, message: 'Invalid email/username or password' })
    }

    const { data, error } = await createAuthClient().auth.signInWithPassword({
      email: isEmail ? identifier : usernameAuthEmail(identifier),
      password: req.body.password,
    })
    if (error?.code === 'email_not_confirmed') {
      return res.status(403).json({ success: false, message: 'Confirm your email address before signing in' })
    }
    if (error || !data.session || !data.user) {
      return res.status(401).json({ success: false, message: 'Invalid email/username or password' })
    }

    const { data: profile, error: profileError } = await selectProfile(data.user.id, true)
    if (profileError) return res.status(500).json({ success: false, message: profileError.message })
    if (!profile) return res.status(403).json({ success: false, message: 'No Intervia profile is linked to this account' })

    res.json({ success: true, ...sessionResponse(data.session, profile) })
  }),
)

router.post(
  '/complete-oauth-profile',
  requireAuth,
  validatePayload({
    role: { type: 'string', values: ['farmer', 'customer'] },
    phone: {
      type: 'string',
      pattern: /^[0-9]{11}$/,
      patternMessage: 'phone must contain exactly 11 digits',
    },
    municipality: { type: 'string' },
  }),
  asyncRoute(async (req, res) => {
    const { data: setup, error: setupError } = await supabase
      .from('users')
      .select('role_setup_required')
      .eq('id', req.user.id)
      .maybeSingle()
    if (setupError) {
      console.error('OAuth profile setup is unavailable; apply the latest Supabase schema', setupError)
      return res.status(503).json({
        success: false,
        message: 'Social sign-in setup needs the latest Supabase schema. Run supabase/schema.sql in the SQL Editor.',
      })
    }
    if (!setup) return res.status(404).json({ success: false, message: 'No Intervia profile is linked to this account' })

    // New accounts must submit the form first. Returning users skip this block.
    if (setup.role_setup_required) {
      const { role, phone } = req.body
      const municipality = req.body.municipality?.trim()
      if (!role) return res.json({ success: true, needsProfile: true })
      if (!phone || !municipality) {
        return res.status(400).json({ success: false, message: 'Enter your phone number and municipality' })
      }

      const { error } = await supabase
        .from('users')
        .update({ role, phone, municipality, role_setup_required: false })
        .eq('id', req.user.id)
        .eq('role_setup_required', true)
      if (error) return res.status(400).json({ success: false, message: error.message })
    }

    const { data: user, error: profileError } = await selectProfile(req.user.id)
    if (profileError) return res.status(500).json({ success: false, message: profileError.message })

    // Use the Google photo unless the user uploaded their own.
    if (!getOwnedProfileImagePath(user.avatar_url, req.user.id)) {
      const { data: authData, error: authError } = await supabase.auth.admin.getUserById(req.user.id)
      const metadata = authData?.user?.user_metadata
      const photo = metadata?.avatar_url || metadata?.picture

      if (authError) console.error('Could not read the social profile photo', authError)
      if (photo && photo !== user.avatar_url) {
        const { error } = await supabase.from('users').update({ avatar_url: photo }).eq('id', req.user.id)
        if (error) console.error('Could not save the social profile photo', error)
        else user.avatar_url = photo
      }
    }

    res.json({ success: true, user })
  }),
)

export const userRouter = Router()
userRouter.post(
  '/:id/avatar',
  requireAuth,
  requireSelf('id'),
  express.raw({ type: 'image/*', limit: '5mb' }),
  asyncRoute(async (req, res) => {
    const contentType = req.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    const format = getProductImageFormat(contentType, req.body)
    if (!format) {
      return res.status(415).json({ success: false, message: 'Choose a valid JPEG, PNG, or WebP profile photo.' })
    }

    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('avatar_url')
      .eq('id', req.user.id)
      .single()
    if (profileError?.code === '42703' && profileError.message.includes('avatar_url')) {
      return res.status(503).json({ success: false, message: 'Apply the latest supabase/schema.sql before changing profile photos.' })
    }
    if (profileError) return res.status(500).json({ success: false, message: profileError.message })

    const path = `profiles/${req.user.id}/${randomUUID()}.${format.extension}`
    const { error: uploadError } = await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .upload(path, req.body, { contentType: format.mimeType, cacheControl: '3600', upsert: false })
    if (uploadError) {
      console.error('Profile image upload failed', uploadError)
      return res.status(502).json({
        success: false,
        message: 'Profile photo upload failed. Check that the product_uploads bucket is configured.',
      })
    }

    const { data: user, error: updateError } = await supabase
      .from('users')
      .update({ avatar_url: supabase.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl })
      .eq('id', req.user.id)
      .select(PROFILE_COLUMNS_WITH_AVATAR)
      .single()
    if (updateError) {
      const { error: cleanupError } = await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([path])
      if (cleanupError) console.error('Could not clean up an unlinked profile image', cleanupError)
      return res.status(400).json({ success: false, message: updateError.message })
    }

    const warning = await removeOwnedProfileImage(profile.avatar_url, req.user.id)
    res.json({ success: true, user, ...(warning ? { warning } : {}) })
  }),
)

userRouter.put(
  '/:id',
  requireAuth,
  requireSelf('id'),
  validatePayload({
    full_name: { type: 'string', minLength: 2 },
    email: { type: 'string', minLength: 3 },
    municipality: { type: 'string' },
    phone: { type: 'string' },
  }),
  asyncRoute(async (req, res) => {
    const allowed = ['full_name', 'email', 'municipality', 'phone']
    const updates = Object.fromEntries(
      Object.entries(req.body)
        .filter(([key, value]) => allowed.includes(key) && value !== undefined)
        .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]),
    )
    if (!Object.keys(updates).length) {
      return res.status(400).json({ success: false, message: 'Provide at least one profile field to update' })
    }

    let emailChangePending = false
    if (updates.email) {
      updates.email = updates.email.toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updates.email)) {
        return res.status(400).json({ success: false, message: 'Enter a valid email address' })
      }
      if (updates.email !== req.user.email) {
        const { data, error } = await supabase.auth.admin.updateUserById(req.user.id, { email: updates.email })
        if (error) return res.status(error.code === 'email_exists' ? 409 : 400).json({ success: false, message: error.message })
        emailChangePending = data.user.email !== updates.email
      }
      delete updates.email
    }

    if (Object.keys(updates).length) {
      const { error } = await supabase
        .from('users')
        .update(updates)
        .eq('id', req.user.id)
      if (error) return res.status(error.code === '23505' ? 409 : 400).json({ success: false, message: error.message })
    }

    const { data: user, error } = await selectProfile(req.user.id)
    if (error) return res.status(500).json({ success: false, message: error.message })
    res.json({ success: true, user, emailChangePending })
  }),
)

export default router
