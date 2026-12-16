import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import { requestLogger } from './middleware/requestLogger.js'
import authRouter, { userRouter } from './routes/auth.js'
import productsRouter from './routes/products.js'
import marketPricesRouter from './routes/marketPrices.js'
import cartRouter from './routes/cart.js'
import ordersRouter, { notificationRouter } from './routes/orders.js'
import notificationsRouter from './routes/notifications.js'

if (!process.env.WEBHOOK_SECRET) throw new Error('WEBHOOK_SECRET must be configured')

const app = express()
const port = Number(process.env.PORT) || 5000
const allowedOrigins = new Set([
  'https://intervialocal.vercel.app',
  ...(process.env.FRONTEND_ORIGIN || 'http://localhost:5500')
    .split(',')
    .map((origin) => origin.trim()),
])

app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use(helmet({ contentSecurityPolicy: false }))
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has('*') || allowedOrigins.has(origin)) return callback(null, true)
    callback(new Error('Origin is not allowed by CORS'))
  },
}))
app.use(express.json({ limit: '1mb' }))
app.use(requestLogger)

const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false })
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false })
app.use('/api', apiLimiter)
app.use('/api/auth', authLimiter)

app.get('/api/health', (_req, res) => res.json({ success: true, status: 'ok' }))
app.use('/api/auth', authRouter)
app.use('/api/users', userRouter)
app.use('/api/products', productsRouter)
app.use('/api/market-prices', marketPricesRouter)
app.use('/api/cart', cartRouter)
app.use('/api/orders', ordersRouter)
app.use('/api/notifications', notificationsRouter)
app.use('/webhooks', notificationRouter)
app.use('/api/webhooks', notificationRouter)

app.use((error, _req, res, _next) => {
  console.error(error)
  if (res.headersSent) return
  const status = error.status || (error.message === 'Origin is not allowed by CORS' ? 403 : 500)
  res.status(status).json({ success: false, message: status === 500 ? 'An unexpected server error occurred' : error.message })
})

app.listen(port, () => console.info(`Intervia API listening on port ${port}`))
