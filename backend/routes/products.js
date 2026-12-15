import { Router } from 'express'
import { supabase, asyncRoute } from '../lib/supabase.js'
import { requireAuth, requireRole } from '../middleware/authMiddleware.js'
import { productSchema, validatePayload } from '../middleware/validatePayload.js'

const router = Router()

router.get(
  '/',
  asyncRoute(async (req, res) => {
    let query = supabase
      .from('products')
      .select('*, farmer:users!products_farmer_id_fkey(id, full_name, municipality)')
      .order('created_at', { ascending: false })
    const search = req.query.search?.trim()
    const category = req.query.category?.trim()
    if (search) query = query.ilike('name', `%${search.replace(/[%_,]/g, '')}%`)
    if (category && category !== 'All') query = query.eq('category', category)

    const { data, error } = await query
    if (error) return res.status(500).json({ success: false, message: error.message })
    res.json({ success: true, products: data })
  }),
)

router.post(
  '/',
  requireAuth,
  requireRole('farmer'),
  validatePayload(productSchema),
  asyncRoute(async (req, res) => {
    const { data, error } = await supabase
      .from('products')
      .insert({ ...req.body, farmer_id: req.user.id, image_url: req.body.image_url || null })
      .select('*')
      .single()
    if (error) return res.status(400).json({ success: false, message: error.message })
    res.status(201).json({ success: true, product: data })
  }),
)

router.put(
  '/:id',
  requireAuth,
  requireRole('farmer'),
  validatePayload(productSchema),
  asyncRoute(async (req, res) => {
    const { data, error } = await supabase
      .from('products')
      .update({ ...req.body, image_url: req.body.image_url || null })
      .eq('id', req.params.id)
      .eq('farmer_id', req.user.id)
      .select('*')
      .maybeSingle()
    if (error) return res.status(400).json({ success: false, message: error.message })
    if (!data) return res.status(404).json({ success: false, message: 'Listing not found or not owned by this farmer' })
    res.json({ success: true, product: data })
  }),
)

router.delete(
  '/:id',
  requireAuth,
  requireRole('farmer'),
  asyncRoute(async (req, res) => {
    const { data, error } = await supabase
      .from('products')
      .delete()
      .eq('id', req.params.id)
      .eq('farmer_id', req.user.id)
      .select('id')
      .maybeSingle()
    if (error) {
      if (error.code === '23503') {
        return res.status(409).json({ success: false, message: 'This listing has order history and cannot be deleted' })
      }
      return res.status(400).json({ success: false, message: error.message })
    }
    if (!data) return res.status(404).json({ success: false, message: 'Listing not found or not owned by this farmer' })
    res.json({ success: true })
  }),
)

export default router
