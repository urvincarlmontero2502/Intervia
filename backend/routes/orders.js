import { Router } from 'express'
import { timingSafeEqual } from 'node:crypto'
import { supabase, asyncRoute } from '../lib/supabase.js'
import { requireAuth, requireRole, requireSelf } from '../middleware/authMiddleware.js'

const router = Router()
const ORDER_STATUSES = ['Pending', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled']

async function createOrder(req, res) {
  const { items: requestedItems, delivery } = req.body ?? {}
  if (!Array.isArray(requestedItems) || !requestedItems.length) {
    return res.status(400).json({ success: false, error: 'At least one checkout item is required' })
  }
  if (requestedItems.some((item) => !item || typeof item !== 'object' || Array.isArray(item)
    || typeof item.productId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.productId)
    || !Number.isInteger(item.quantity)
    || item.quantity < 1)) {
    return res.status(400).json({ success: false, error: 'Each item requires a valid productId and positive integer quantity' })
  }
  if (!delivery || typeof delivery !== 'object' || Array.isArray(delivery)
    || typeof delivery.address !== 'string' || !delivery.address.trim()
    || typeof delivery.contact !== 'string' || !delivery.contact.trim()) {
    return res.status(400).json({ success: false, error: 'Delivery must include a non-empty address and contact' })
  }

  const ids = [...new Set(requestedItems.map((item) => item.productId))]
  const { data: products, error: productError } = await supabase
    .from('products')
    .select('id, name, price_per_unit')
    .in('id', ids)
  if (productError) return res.status(500).json({ success: false, error: productError.message })
  const productsById = new Map(products.map((product) => [product.id, product]))
  let items
  try {
    items = requestedItems.map((item) => {
      const product = productsById.get(item.productId)
      if (!product) throw new Error('A product in your cart no longer exists')
      const productPrice = Number(product.price_per_unit)
      return {
        product_id: product.id,
        product_name: product.name,
        quantity_ordered: item.quantity,
        product_price: productPrice,
        total_amount: Number((productPrice * item.quantity).toFixed(2)),
      }
    }).sort((left, right) => left.product_id.localeCompare(right.product_id))
  } catch (error) {
    return res.status(409).json({ success: false, error: error.message })
  }

  const { data, error } = await supabase.rpc('create_orders', {
    p_customer_id: req.user.id,
    p_items: items,
    p_delivery_info: { address: delivery.address.trim(), contact: delivery.contact.trim() },
  })
  if (error) {
    const status = error.code === 'P0001'
      ? (/not found/i.test(error.message) ? 404 : 409)
      : (['22P02', '23503', '23514', '22023'].includes(error.code) ? 400 : 500)
    return res.status(status).json({ success: false, error: error.message })
  }
  const orders = data.map((order) => ({
    ...order,
    orderDetails: { ...order.orderDetails, product_price: Number(order.orderDetails.product_price), total_amount: Number(order.orderDetails.total_amount) },
  }))
  const responseItems = orders.map(({ orderId, orderDetails }) => ({
    id: orderId,
    productId: orderDetails.product_id,
    productName: orderDetails.product_name,
    quantity: orderDetails.quantity_ordered,
    productPrice: orderDetails.product_price,
    totalAmount: orderDetails.total_amount,
  }))
  const totalAmount = Number(responseItems.reduce((sum, item) => sum + item.totalAmount, 0).toFixed(2))
  res.status(201).json({
    success: true,
    orderId: orders[0].checkoutId,
    status: 'pending',
    totalAmount,
    items: responseItems,
  })
}

async function recordStatusNotification(orderId, status) {
  const message = `Order status updated to ${status}`
  const { error } = await supabase.from('order_notifications').insert({
    order_id: orderId,
    event_type: 'status_changed',
    status,
    message,
  })
  if (error && error.code !== '23505') throw new Error(error.message)
}

router.post('/', requireAuth, requireRole('customer'), asyncRoute(createOrder))

router.get(
  '/customer/:customerId',
  requireAuth,
  requireRole('customer'),
  requireSelf('customerId'),
  asyncRoute(async (req, res) => {
    const { data, error } = await supabase
      .from('orders')
      .select('*, product:products(id, image_url, farmer:users!products_farmer_id_fkey(full_name, municipality))')
      .eq('customer_id', req.user.id)
      .order('created_at', { ascending: false })
    if (error) return res.status(500).json({ success: false, message: error.message })
    res.json({ success: true, orders: data })
  }),
)

router.get(
  '/farmer/:farmerId',
  requireAuth,
  requireRole('farmer'),
  requireSelf('farmerId'),
  asyncRoute(async (req, res) => {
    const { data, error } = await supabase
      .from('orders')
      .select('*, product:products!inner(id, farmer_id, image_url, farmer:users!products_farmer_id_fkey(full_name, municipality)), customer:users!orders_customer_id_fkey(id, full_name, email, phone, municipality)')
      .eq('product.farmer_id', req.user.id)
      .order('created_at', { ascending: false })
    if (error) return res.status(500).json({ success: false, message: error.message })
    res.json({ success: true, orders: data })
  }),
)

router.patch(
  '/:orderId/status',
  requireAuth,
  requireRole('farmer'),
  asyncRoute(async (req, res) => {
    const { status } = req.body ?? {}
    if (!ORDER_STATUSES.includes(status) || status === 'Pending') {
      return res.status(400).json({ success: false, message: 'Provide a valid next order status' })
    }
    const { data, error } = await supabase.rpc('update_order_status', {
      p_order_id: req.params.orderId,
      p_farmer_id: req.user.id,
      p_status: status,
    })
    if (error) {
      const code = error.code === 'P0001'
        ? (error.message.includes('not found') ? 404 : 409)
        : (error.code === '22P02' ? 400 : 500)
      return res.status(code).json({ success: false, message: error.message })
    }
    res.json({ success: true, order: data })
  }),
)

export const notificationRouter = Router()
notificationRouter.post(
  '/order-status',
  asyncRoute(async (req, res) => {
    const supplied = Buffer.from(req.get('x-webhook-secret') ?? '')
    const expected = Buffer.from(process.env.WEBHOOK_SECRET ?? '')
    if (!expected.length || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return res.status(401).json({ success: false, message: 'Invalid webhook secret' })
    }
    const record = req.body?.record ?? req.body?.new ?? req.body
    const orderId = record?.id
    const status = record?.status
    if (!orderId || !ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: 'Webhook payload must include an order id and valid status' })
    }
    const { data: order, error } = await supabase
      .from('orders')
      .select('id')
      .eq('id', orderId)
      .maybeSingle()
    if (error) return res.status(500).json({ success: false, message: error.message })
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' })
    await recordStatusNotification(orderId, status)
    res.status(202).json({ success: true })
  }),
)

export { createOrder }
export default router
