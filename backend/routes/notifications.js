import { Router } from 'express'
import { supabase, asyncRoute } from '../lib/supabase.js'
import { requireAuth, requireSelf } from '../middleware/authMiddleware.js'

const router = Router()

router.get(
  '/:userId',
  requireAuth,
  requireSelf('userId'),
  asyncRoute(async (req, res) => {
    let orderQuery = supabase.from('orders').select('id').limit(500)
    if (req.user.role === 'customer') {
      orderQuery = orderQuery.eq('customer_id', req.user.id)
    } else {
      orderQuery = supabase
        .from('orders')
        .select('id, product:products!inner(farmer_id)')
        .eq('product.farmer_id', req.user.id)
        .limit(500)
    }
    const { data: orders, error: orderError } = await orderQuery
    if (orderError) return res.status(500).json({ success: false, message: orderError.message })
    const ids = orders.map((order) => order.id)
    if (!ids.length) return res.json({ success: true, notifications: [] })

    const { data, error } = await supabase
      .from('order_notifications')
      .select('*, order:orders(id, customer_id, product_id, product_name)')
      .in('order_id', ids)
      .order('created_at', { ascending: false })
      .limit(100)
    if (error) return res.status(500).json({ success: false, message: error.message })
    res.json({ success: true, notifications: data })
  }),
)

export default router
