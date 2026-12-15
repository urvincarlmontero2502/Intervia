import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  getOwnedProductImagePath,
  getOwnedProfileImagePath,
  getProductImageFormat,
  isOwnedProfileImagePath,
  isOwnedProductImagePath,
} from '../lib/productImages.js'

const farmerId = '9c1d9e7d-05d2-48da-b58c-a93c567e4b7f'
const projectUrl = 'https://example.supabase.co'

test('accepts supported product image signatures', () => {
  assert.equal(getProductImageFormat('image/jpeg', Buffer.from([0xff, 0xd8, 0xff])).extension, 'jpg')
  assert.equal(getProductImageFormat('image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).extension, 'png')
  assert.equal(getProductImageFormat('image/webp', Buffer.from('RIFF0000WEBP')).extension, 'webp')
})

test('rejects unsupported, empty, and mismatched image data', () => {
  assert.equal(getProductImageFormat('image/gif', Buffer.from('GIF89a')), null)
  assert.equal(getProductImageFormat('image/png', Buffer.alloc(0)), null)
  assert.equal(getProductImageFormat('image/jpeg', Buffer.from('not a jpeg')), null)
})

test('only accepts cleanup paths belonging to the authenticated farmer', () => {
  const path = `products/${farmerId}/3ce26f30-186c-4c66-8b74-4d15b9f4d36a.webp`
  assert.equal(isOwnedProductImagePath(path, farmerId), true)
  assert.equal(isOwnedProductImagePath(path, 'another-farmer'), false)
  assert.equal(isOwnedProductImagePath(`products/${farmerId}/../secret.jpg`, farmerId), false)
})

test('extracts owned image paths only from this public bucket', () => {
  const imageUrl = `${projectUrl}/storage/v1/object/public/product_uploads/products/${farmerId}/3ce26f30-186c-4c66-8b74-4d15b9f4d36a.jpg`
  assert.equal(getOwnedProductImagePath(imageUrl, farmerId, projectUrl), `products/${farmerId}/3ce26f30-186c-4c66-8b74-4d15b9f4d36a.jpg`)
  assert.equal(getOwnedProductImagePath(imageUrl.replace('product_uploads', 'other-bucket'), farmerId, projectUrl), null)
  assert.equal(getOwnedProductImagePath(imageUrl, 'another-farmer', projectUrl), null)
})

test('only accepts profile image paths belonging to the authenticated user', () => {
  const path = `profiles/${farmerId}/3ce26f30-186c-4c66-8b74-4d15b9f4d36a.webp`
  assert.equal(isOwnedProfileImagePath(path, farmerId), true)
  assert.equal(isOwnedProfileImagePath(path, 'another-user'), false)
  assert.equal(isOwnedProfileImagePath(`profiles/${farmerId}/../secret.jpg`, farmerId), false)
})

test('extracts owned profile images only from this public bucket', () => {
  const imageUrl = `${projectUrl}/storage/v1/object/public/product_uploads/profiles/${farmerId}/3ce26f30-186c-4c66-8b74-4d15b9f4d36a.jpg`
  assert.equal(getOwnedProfileImagePath(imageUrl, farmerId, projectUrl), `profiles/${farmerId}/3ce26f30-186c-4c66-8b74-4d15b9f4d36a.jpg`)
  assert.equal(getOwnedProfileImagePath(imageUrl.replace('product_uploads', 'other-bucket'), farmerId, projectUrl), null)
  assert.equal(getOwnedProfileImagePath(imageUrl, 'another-user', projectUrl), null)
})
