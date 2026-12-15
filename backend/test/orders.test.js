import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.SUPABASE_URL ||= 'https://example.supabase.co'
process.env.SUPABASE_ANON_KEY ||= 'test-anon-key'
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-service-role-key'

const { createOrder } = await import('../routes/orders.js')

function responseStub() {
  return {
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
}

test('checkout rejects snake_case client-supplied product data', async () => {
  const res = responseStub()
  await createOrder({
    user: { id: 'customer-id' },
    body: {
      items: [{ product_id: 'a-product-id', quantity_ordered: 1 }],
      delivery: { address: 'Main Street', contact: '555-0100' },
    },
  }, res)

  assert.equal(res.statusCode, 400)
  assert.match(res.body.error, /productId/)
})

test('checkout requires a positive integer quantity', async () => {
  const res = responseStub()
  await createOrder({
    user: { id: 'customer-id' },
    body: {
      items: [{ productId: '4a04865a-7b6c-4acd-8c96-2b154db4722b', quantity: 1.5 }],
      delivery: { address: 'Main Street', contact: '555-0100' },
    },
  }, res)

  assert.equal(res.statusCode, 400)
  assert.match(res.body.error, /positive integer quantity/)
})

test('checkout requires both delivery address and contact', async () => {
  const res = responseStub()
  await createOrder({
    user: { id: 'customer-id' },
    body: {
      items: [{ productId: '4a04865a-7b6c-4acd-8c96-2b154db4722b', quantity: 1 }],
      delivery: { address: 'Main Street' },
    },
  }, res)

  assert.equal(res.statusCode, 400)
  assert.match(res.body.error, /address and contact/)
})
