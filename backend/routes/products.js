import express, { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { supabase, asyncRoute } from '../lib/supabase.js'
import {
  getOwnedProductImagePath,
  getProductImageFormat,
  isOwnedProductImagePath,
  PRODUCT_IMAGE_BUCKET,
} from '../lib/productImages.js'
import { requireAuth, requireRole } from '../middleware/authMiddleware.js'
import { productSchema, validatePayload } from '../middleware/validatePayload.js'

const router = Router()

async function removeOwnedProductImage(imageUrl, ownerId) {
  const path = getOwnedProductImagePath(imageUrl, ownerId)
  if (!path) return null

  try {
    const { error } = await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([path])
    if (error) throw error
    return null
  } catch (error) {
    console.error('Could not remove an old product image from Supabase Storage', error)
    return 'The listing was saved, but its previous image could not be removed from storage.'
  }
}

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
  '/images',
  requireAuth,
  requireRole('farmer'),
  express.raw({ type: 'image/*', limit: '5mb' }),
  asyncRoute(async (req, res) => {
    const contentType = req.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    const format = getProductImageFormat(contentType, req.body)
    if (!format) {
      return res.status(415).json({ success: false, message: 'Choose a valid JPEG, PNG, or WebP image.' })
    }

    const path = `products/${req.user.id}/${randomUUID()}.${format.extension}`
    const { error } = await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .upload(path, req.body, { contentType: format.mimeType, cacheControl: '3600', upsert: false })
    if (error) {
      console.error('Product image upload failed', error)
      return res.status(502).json({
        success: false,
        message: 'Image upload failed. Check that the product_uploads bucket is configured.',
      })
    }

    const { data } = supabase.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(path)
    res.status(201).json({ success: true, imageUrl: data.publicUrl, path })
  }),
)

router.delete(
  '/images',
  requireAuth,
  requireRole('farmer'),
  validatePayload({ path: { type: 'string', required: true } }),
  asyncRoute(async (req, res) => {
    const { path } = req.body
    if (!isOwnedProductImagePath(path, req.user.id)) {
      return res.status(403).json({ success: false, message: 'You can only remove your own uploaded product images.' })
    }

    const { error } = await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([path])
    if (error) {
      console.error('Uploaded product image cleanup failed', error)
      return res.status(502).json({ success: false, message: 'The uploaded image could not be removed from storage.' })
    }
    res.json({ success: true })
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
    const { data: existing, error: lookupError } = await supabase
      .from('products')
      .select('image_url')
      .eq('id', req.params.id)
      .eq('farmer_id', req.user.id)
      .maybeSingle()
    if (lookupError) return res.status(400).json({ success: false, message: lookupError.message })
    if (!existing) return res.status(404).json({ success: false, message: 'Listing not found or not owned by this farmer' })

    const { data, error } = await supabase
      .from('products')
      .update({ ...req.body, image_url: req.body.image_url || null })
      .eq('id', req.params.id)
      .eq('farmer_id', req.user.id)
      .select('*')
      .maybeSingle()
    if (error) return res.status(400).json({ success: false, message: error.message })
    if (!data) return res.status(404).json({ success: false, message: 'Listing not found or not owned by this farmer' })
    const warning = existing.image_url !== data.image_url
      ? await removeOwnedProductImage(existing.image_url, req.user.id)
      : null
    res.json({ success: true, product: data, ...(warning ? { warning } : {}) })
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
      .select('id, image_url')
      .maybeSingle()
    if (error) {
      if (error.code === '23503') {
        return res.status(409).json({ success: false, message: 'This listing has order history and cannot be deleted' })
      }
      return res.status(400).json({ success: false, message: error.message })
    }
    if (!data) return res.status(404).json({ success: false, message: 'Listing not found or not owned by this farmer' })
    const warning = await removeOwnedProductImage(data.image_url, req.user.id)
    res.json({ success: true, ...(warning ? { warning } : {}) })
  }),
)

export default router
