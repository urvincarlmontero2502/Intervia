import { Router } from 'express'
import { asyncRoute } from '../lib/supabase.js'
import { fetchHapiFoodPrices } from '../lib/hapiFoodPrices.js'

const router = Router()
const CACHE_DURATION_MS = 15 * 60 * 1000
let cachedPrices
let cacheExpiresAt = 0

router.get(
  '/',
  asyncRoute(async (_req, res) => {
    if (!cachedPrices || Date.now() >= cacheExpiresAt) {
      cachedPrices = await fetchHapiFoodPrices()
      cacheExpiresAt = Date.now() + CACHE_DURATION_MS
    }
    res.json({ success: true, ...cachedPrices })
  }),
)

export default router
