import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const MEDIA = fileURLToPath(new URL('../src/assets/media/', import.meta.url))
const CHAT_UPLOAD_EDGE = 2000
const WIDE_ENOUGH = new Set(['feld72-team-photo.webp'])

test('no master is a chat upload, which arrives scaled to 2000 px on its long edge', async () => {
  const scaled = []
  for (const file of readdirSync(MEDIA).filter((name) => /\.(webp|png|jpe?g|avif)$/.test(name))) {
    const { width, height } = await sharp(MEDIA + file).metadata()
    if (Math.max(width, height) === CHAT_UPLOAD_EDGE && !WIDE_ENOUGH.has(file)) scaled.push(file)
  }
  assert.deepEqual(scaled, [], 'take the original from Drive, a .zip in the chat or a committed file (README, "Media")')
})
