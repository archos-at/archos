// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { addInternalNote, readSupportImage, uploadSupportImage } from './media'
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
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('PostHog media', () => {
  test('uploads an image to the project media store with the personal key, as the `image` part', async () => {
    const fetchImpl = vi.fn(async () => json(201, { id: MEDIA_ID, image_location: `/uploaded_media/${MEDIA_ID}` }))

    const id = await uploadSupportImage(config, { bytes: new Uint8Array([1, 2]), contentType: 'image/png', filename: 'plan.png' }, fetchImpl)

    expect(id).toBe(MEDIA_ID)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://eu.posthog.com/api/projects/269895/uploaded_media/')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer phx_secret')
    const image = (init.body as FormData).get('image') as File
    expect(image.name).toBe('plan.png')
    expect(image.type).toBe('image/png')
  })

  test('reads an image back only as one of the inline-safe types', async () => {
    const png = vi.fn(async () => new Response(new Uint8Array([9]), { headers: { 'Content-Type': 'image/png' } }))
    await expect(readSupportImage(config, MEDIA_ID, png)).resolves.toEqual({ bytes: new Uint8Array([9]), contentType: 'image/png' })
    expect(png).toHaveBeenCalledWith(`https://eu.posthog.com/uploaded_media/${MEDIA_ID}`, expect.anything())

    const download = vi.fn(async () => new Response('x', { headers: { 'Content-Type': 'application/octet-stream' } }))
    await expect(readSupportImage(config, MEDIA_ID, download)).resolves.toBeNull()
  })

  test('posts the images as an internal note the reporter never sees', async () => {
    const fetchImpl = vi.fn(async () => json(201, {}))
    const richContent = { type: 'doc' as const, content: [{ type: 'image', attrs: { src: 'x' } }] }

    await addInternalNote(config, 'ticket-1', { message: 'Bilder', richContent }, fetchImpl)

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://eu.posthog.com/api/projects/269895/conversations/tickets/ticket-1/reply/')
    expect(JSON.parse(init.body as string)).toEqual({ message: 'Bilder', is_private: true, rich_content: richContent })
  })
})
