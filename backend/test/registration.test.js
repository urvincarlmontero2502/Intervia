import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registrationSchema, validatePayload } from '../middleware/validatePayload.js'
import {
  getRegistrationIdentity,
  normalizeUsername,
  USERNAME_PATTERN,
  usernameAuthEmail,
} from '../lib/usernameAuth.js'

function validateRegistration({ phone = '09123456789', email = 'test@example.com', username } = {}) {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
  let continued = false

  validatePayload(registrationSchema)(
    {
      body: {
        full_name: 'Test User',
        ...(email ? { email } : {}),
        ...(username ? { username } : {}),
        password: 'test-password',
        role: 'customer',
        phone,
      },
    },
    res,
    () => { continued = true },
  )

  return { res, continued }
}

test('registration accepts an 11-digit phone number', () => {
  const { res, continued } = validateRegistration()
  assert.equal(continued, true)
  assert.equal(res.statusCode, 200)
})

test('registration rejects phone numbers that are not exactly 11 digits', () => {
  for (const phone of ['0912345678', '091234567890', '09123abc789']) {
    const { res, continued } = validateRegistration({ phone })
    assert.equal(continued, false)
    assert.equal(res.statusCode, 400)
    assert.match(res.body.message, /phone must contain exactly 11 digits/)
  }
})

test('registration accepts a username without an email', () => {
  const { res, continued } = validateRegistration({ email: '', username: 'Farmer_01' })
  assert.equal(continued, true)
  assert.equal(res.statusCode, 200)
})

test('registration rejects usernames outside the allowed format', () => {
  const { res, continued } = validateRegistration({ email: '', username: 'farmer one' })
  assert.equal(continued, false)
  assert.equal(res.statusCode, 400)
  assert.match(res.body.message, /username must be/)
})

test('username auth identity is normalized and uses a non-deliverable alias', () => {
  assert.equal(USERNAME_PATTERN.test(normalizeUsername('Farmer_01')), true)
  assert.equal(usernameAuthEmail('Farmer_01'), 'farmer_01@accounts.intervia.invalid')
})

test('registration requires exactly one login identity', () => {
  assert.deepEqual(getRegistrationIdentity('', ' Farmer_01 '), { username: 'farmer_01' })
  assert.deepEqual(getRegistrationIdentity(' TEST@example.com ', ''), { email: 'test@example.com' })
  assert.equal(getRegistrationIdentity('', ''), null)
  assert.equal(getRegistrationIdentity('test@example.com', 'farmer_01'), null)
})
