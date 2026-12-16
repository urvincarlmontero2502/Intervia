export function validatePayload(schema) {
  return (req, res, next) => {
    const body = req.body ?? {}
    const errors = []

    for (const [field, rule] of Object.entries(schema)) {
      const value = body[field]
      if (rule.required && (value === undefined || value === null || value === '')) {
        errors.push(`${field} is required`)
        continue
      }
      if (value === undefined || value === null) continue
      if (rule.type === 'string' && typeof value !== 'string') errors.push(`${field} must be a string`)
      if (rule.type === 'number' && (!Number.isFinite(Number(value)) || typeof value === 'boolean')) {
        errors.push(`${field} must be a number`)
      }
      if (rule.type === 'integer' && (!Number.isInteger(Number(value)) || typeof value === 'boolean')) {
        errors.push(`${field} must be an integer`)
      }
      if (rule.type === 'object' && (typeof value !== 'object' || Array.isArray(value))) {
        errors.push(`${field} must be an object`)
      }
      if (rule.type === 'array' && !Array.isArray(value)) errors.push(`${field} must be an array`)
      if (rule.type === 'string' && typeof value === 'string' && rule.minLength && value.trim().length < rule.minLength) {
        errors.push(`${field} must be at least ${rule.minLength} characters`)
      }
      if (rule.type === 'string' && typeof value === 'string' && value !== '' && rule.pattern && !rule.pattern.test(value)) {
        errors.push(rule.patternMessage || `${field} is invalid`)
      }
      if (rule.type === 'number' && Number.isFinite(Number(value))) {
        if (rule.min !== undefined && Number(value) < rule.min) errors.push(`${field} must be at least ${rule.min}`)
      }
      if (rule.type === 'integer' && Number.isInteger(Number(value))) {
        if (rule.min !== undefined && Number(value) < rule.min) errors.push(`${field} must be at least ${rule.min}`)
      }
      if (rule.values && !rule.values.includes(value)) errors.push(`${field} must be one of: ${rule.values.join(', ')}`)
    }

    if (errors.length) return res.status(400).json({ success: false, message: errors.join('; ') })
    next()
  }
}

export const registrationSchema = {
  full_name: { type: 'string', required: true, minLength: 2 },
  email: { type: 'string' },
  username: { type: 'string', pattern: /^[A-Za-z0-9_]{3,24}$/, patternMessage: 'username must be 3–24 letters, numbers, or underscores' },
  password: { type: 'string', required: true, minLength: 8 },
  role: { type: 'string', required: true, values: ['farmer', 'customer'] },
  municipality: { type: 'string' },
  phone: {
    type: 'string',
    required: true,
    pattern: /^[0-9]{11}$/,
    patternMessage: 'phone must contain exactly 11 digits',
  },
}

export const productSchema = {
  name: { type: 'string', required: true, minLength: 2 },
  category: { type: 'string', required: true, minLength: 2 },
  price_per_unit: { type: 'number', required: true, min: 0.01 },
  unit: { type: 'string', required: true, minLength: 1 },
  stock_quantity: { type: 'integer', required: true, min: 0 },
  image_url: { type: 'string' },
}

export const cartSchema = {
  user_id: { type: 'string', required: true, minLength: 1 },
  product_id: { type: 'string', required: true, minLength: 1 },
  quantity: { type: 'integer', required: true, min: 1 },
}

export const cartUpdateSchema = {
  quantity: { type: 'integer', required: true, min: 1 },
}
