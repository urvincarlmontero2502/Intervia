export const PRODUCT_IMAGE_BUCKET = 'product_uploads'

const imageFormats = {
  'image/jpeg': {
    extension: 'jpg',
    matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  'image/png': {
    extension: 'png',
    matches: (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  'image/webp': {
    extension: 'webp',
    matches: (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
  },
}

export function getProductImageFormat(contentType, buffer) {
  if (!Buffer.isBuffer(buffer)) return null
  const mimeType = String(contentType || '').split(';', 1)[0].trim().toLowerCase()
  const format = imageFormats[mimeType]
  return format?.matches(buffer) ? { mimeType, extension: format.extension } : null
}

export function isOwnedProductImagePath(path, ownerId) {
  if (typeof path !== 'string') return false
  const segments = path.split('/')
  return segments.length === 3
    && segments[0] === 'products'
    && segments[1] === ownerId
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i.test(segments[2])
}

export function getOwnedProductImagePath(imageUrl, ownerId, supabaseUrl = process.env.SUPABASE_URL) {
  if (typeof imageUrl !== 'string' || typeof supabaseUrl !== 'string') return null

  try {
    const url = new URL(imageUrl)
    const projectUrl = new URL(supabaseUrl)
    const prefix = `${projectUrl.pathname.replace(/\/$/, '')}/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/`
    if (url.origin !== projectUrl.origin || url.search || url.hash || !url.pathname.startsWith(prefix)) return null

    const path = url.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/')
    return isOwnedProductImagePath(path, ownerId) ? path : null
  } catch {
    return null
  }
}

export function isOwnedProfileImagePath(path, ownerId) {
  if (typeof path !== 'string') return false
  const segments = path.split('/')
  return segments.length === 3
    && segments[0] === 'profiles'
    && segments[1] === ownerId
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i.test(segments[2])
}

export function getOwnedProfileImagePath(imageUrl, ownerId, supabaseUrl = process.env.SUPABASE_URL) {
  if (typeof imageUrl !== 'string' || typeof supabaseUrl !== 'string') return null

  try {
    const url = new URL(imageUrl)
    const projectUrl = new URL(supabaseUrl)
    const prefix = `${projectUrl.pathname.replace(/\/$/, '')}/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/`
    if (url.origin !== projectUrl.origin || url.search || url.hash || !url.pathname.startsWith(prefix)) return null

    const path = url.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/')
    return isOwnedProfileImagePath(path, ownerId) ? path : null
  } catch {
    return null
  }
}
