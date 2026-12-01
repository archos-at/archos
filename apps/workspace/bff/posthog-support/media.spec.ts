// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { readSupportImage } from './media'
import type { PosthogSupportConfig } from './types'

const config: PosthogSupportConfig = {
  appHost: 'https://eu.posthog.com',
  ingestHost: 'https://eu.i.posthog.com',
  projectId: '269895',
  projectToken: 'phc_public',
  personalApiKey: 'phx_secret', // pragma: allowlist secret
  appOrigin: 'https://app.piloti.at',
}

const MEDIA_ID = '0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70'

describe('PostHog media', () => {
  test('reads an image back only as one of the inline-safe types', async () => {
    const png = vi.fn(async () => new Response(new Uint8Array([9]), { headers: { 'Content-Type': 'image/png' } }))
    await expect(readSupportImage(config, MEDIA_ID, png)).resolves.toEqual({ bytes: new Uint8Array([9]), contentType: 'image/png' })
    expect(png).toHaveBeenCalledWith(`https://eu.posthog.com/uploaded_media/${MEDIA_ID}`, expect.anything())

    const download = vi.fn(async () => new Response('x', { headers: { 'Content-Type': 'application/octet-stream' } }))
    await expect(readSupportImage(config, MEDIA_ID, download)).resolves.toBeNull()
  })

})
