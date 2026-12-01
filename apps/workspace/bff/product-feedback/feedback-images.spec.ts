// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  feedbackImageIds,
  fromPosthogMarkdown,
  imageNote,
  maskAroundImages,
  plainExcerptText,
  toPosthogMarkdown,
} from './feedback-images'

const ID = '0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70'
const config = { appHost: 'https://eu.posthog.com' }
const own = `![Fehler](/api/feedback/images/${ID})`

describe('images in a feedback message', () => {
  test('names the images uploaded through the feedback route, and refuses any other source', () => {
    expect(feedbackImageIds(`Siehe **hier**:\n\n${own}`)).toEqual([ID])
    expect(() => feedbackImageIds('![x](https://tracker.test/p.gif)')).toThrow('uploaded through /api/feedback/images')
    expect(() => feedbackImageIds(Array.from({ length: 11 }, () => own).join('\n'))).toThrow('At most 10')
  })

  test('masks the words and leaves the image links whole', async () => {
    const mask = vi.fn(async (text: string) => text.replace(/AT\d+/g, '[IBAN]'))

    const masked = await maskAroundImages(`IBAN AT611904300234573201\n${own}\nEnde`, mask)

    expect(masked).toBe(`IBAN [IBAN]\n${own}\nEnde`)
    expect(mask.mock.calls.map(([text]) => text).join('')).not.toContain('/api/feedback/images')
  })

  test('points the team at PostHog and the member back at the BFF', () => {
    const posthog = toPosthogMarkdown(own, config)
    expect(posthog).toBe(`![Fehler](https://eu.posthog.com/uploaded_media/${ID})`)
    expect(fromPosthogMarkdown(posthog, config)).toBe(own)
    expect(fromPosthogMarkdown('![x](https://elsewhere.test/uploaded_media/abc)', config)).toContain('elsewhere.test')
  })

  test('shows the images to the team as a TipTap note', () => {
    expect(imageNote([ID], config, 'Bilder:').richContent.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'Bilder:' }] },
      { type: 'image', attrs: { src: `https://eu.posthog.com/uploaded_media/${ID}`, alt: 'Bild 1' } },
    ])
  })

  test('reads as plain words where only an excerpt fits', () => {
    expect(plainExcerptText(`## Upload\n- **bleibt** bei [99 %](https://x.test)\n${own}`)).toBe('Upload\nbleibt bei 99 %\n[Fehler]')
  })
})
