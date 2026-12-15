import { Router } from 'express'
import { supabase, asyncRoute } from '../lib/supabase.js'
import { requireAuth, requireRole, requireSelf } from '../middleware/authMiddleware.js'
import { cartSchema, cartUpdateSchema, validatePayload } from '../middleware/validatePayload.js'

const router = Router()

router.get(
  '/:userId',
  requireAuth,
  requireRole('customer'),
  requireSelf('userId'),
  asyncRoute(async (req, res) => {
    const { data, error } = await supabase
      .from('cart_items')
      .select('id, user_id, product_id, quantity, created_at, product:products(id, farmer_id, name, category, price_per_unit, unit, stock_quantity, image_url, farmer:users!products_farmer_id_fkey(full_name, municipality))')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: true })
    if (error) return res.status(500).json({ success: false, message: error.message })
    res.json({ success: true, items: data })
  }),
)

router.post(
  '/',
  requireAuth,
  requireRole('customer'),
  validatePayload(cartSchema),
  asyncRoute(async (req, res) => {
    if (req.body.user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'You can only update your own cart' })
    }
    const { data, error } = await supabase.rpc('add_cart_item', {
      p_user_id: req.user.id,
      p_product_id: req.body.product_id,
      p_quantity: Number(req.body.quantity),
    })
    if (error) {
      const status = error.code === 'P0001'
        ? (error.message.includes('stock') ? 409 : error.message.includes('not found') ? 404 : 400)
        : 500
      return res.status(status).json({ success: false, message: error.message })
    }
    res.status(201).json({ success: true, item: data })
  }),
)

router.put(
  '/:itemId',
  requireAuth,
  requireRole('customer'),
  validatePayload(cartUpdateSchema),
  asyncRoute(async (req, res) => {
    const { data: current, error: lookupError } = await supabase
      .from('cart_items')
      .select('id, product:products(stock_quantity)')
      .eq('id', req.params.itemId)
      .eq('user_id', req.user.id)
      .maybeSingle()
    if (lookupError) return res.status(500).json({ success: false, message: lookupError.message })
    if (!current) return res.status(404).json({ success: false, message: 'Cart item not found' })
    if (Number(req.body.quantity) > current.product.stock_quantity) {
      return res.status(409).json({ success: false, message: 'Requested quantity exceeds available stock' })
    }
    const { data, error } = await supabase
      .from('cart_items')
      .update({ quantity: Number(req.body.quantity) })
      .eq('id', req.params.itemId)
      .eq('user_id', req.user.id)
      .select('id, user_id, product_id, quantity, product:products(id, name, category, price_per_unit, unit, stock_quantity, image_url, farmer:users!products_farmer_id_fkey(full_name, municipality))')
      .single()
    if (error) return res.status(400).json({ success: false, message: error.message })
    res.json({ success: true, item: data })
  }),
)

router.delete(
  '/:itemId',
  requireAuth,
  requireRole('customer'),
  asyncRoute(async (req, res) => {
    const { data, error } = await supabase
      .from('cart_items')
      .delete()
      .eq('id', req.params.itemId)
      .eq('user_id', req.user.id)
      .select('id')
      .maybeSingle()
    if (error) return res.status(400).json({ success: false, message: error.message })
    if (!data) return res.status(404).json({ success: false, message: 'Cart item not found' })
    res.json({ success: true })
  }),
)

export default router
