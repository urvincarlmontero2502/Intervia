import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registrationSchema, validatePayload } from '../middleware/validatePayload.js'

function validateRegistration(phone) {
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
        email: 'test@example.com',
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
  const { res, continued } = validateRegistration('09123456789')
  assert.equal(continued, true)
  assert.equal(res.statusCode, 200)
})

test('registration rejects phone numbers that are not exactly 11 digits', () => {
  for (const phone of ['0912345678', '091234567890', '09123abc789']) {
    const { res, continued } = validateRegistration(phone)
    assert.equal(continued, false)
    assert.equal(res.statusCode, 400)
    assert.match(res.body.message, /phone must contain exactly 11 digits/)
  }
})
