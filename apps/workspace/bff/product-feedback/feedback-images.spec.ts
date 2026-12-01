// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  fromPosthogMarkdown,
  imageNote,
  maskedTicketText,
  plainExcerptText,
  readFeedbackMarkdown,
} from './feedback-images'

const ID = '0199d7f2-5b3a-7c4e-9a1d-3e8f2b6c5d70'
const config = { appHost: 'https://eu.posthog.com' }
const own = (alt = 'Fehler') => `![${alt}](/api/feedback/images/${ID})`
const maskTerms = async (text: string) => text.replace(/Haus_Sonne|Anna Müller/g, '[maskiert]')

describe('reading a feedback message', () => {
  test('names the images uploaded through the feedback route', () => {
    expect(readFeedbackMarkdown(`Siehe **hier**:\n\n${own()}`).imageIds).toEqual([ID])
  })

  test.each([
    ['an image from elsewhere', '![x](https://tracker.test/p.gif)'],
    ['brackets in the alt', '![a [b]](https://tracker.test/p.gif)'],
    ['an escaped bracket', '![a\\]](https://tracker.test/p.gif)'],
    ['a reference', '![a][r]\n\n[r]: https://tracker.test/p.gif'],
    ['a collapsed reference', '![r][]\n\n[r]: https://tracker.test/p.gif'],
    ['a single-quoted title', "![a](https://tracker.test/p.gif 'x')"],
    ['raw HTML', '<img src="https://tracker.test/p.gif">'],
  ])('refuses %s', (_, markdown) => {
    expect(() => readFeedbackMarkdown(markdown)).toThrow()
  })

  test('counts every own image, whatever its alt looks like', () => {
    const eleven = Array.from({ length: 11 }, () => own('plan [v2]')).join('\n\n')
    expect(() => readFeedbackMarkdown(eleven)).toThrow('At most 10')
    expect(readFeedbackMarkdown(own('plan [v2]')).imageIds).toEqual([ID])
  })
})

describe('the text the ticket gets', () => {
  test('masks the words as typed, not their Markdown escapes or emphasis', async () => {
    const { plainText } = await maskedTicketText('Projekt Haus\\_Sonne für **Anna** Müller', config, maskTerms)

    expect(plainText).toBe('Projekt [maskiert] für [maskiert]')
  })

  test('keeps the images as PostHog links and never sends their alt text or file name', async () => {
    const mask = vi.fn(maskTerms)

    const { plainText, imageIds } = await maskedTicketText(`Vorher\n\n${own('Grundriss Anna Müller')}\n\nNachher`, config, mask)

    expect(imageIds).toEqual([ID])
    expect(plainText).toBe(`Vorher\n\n![Bild 1](https://eu.posthog.com/uploaded_media/${ID})\n\nNachher`)
    expect(mask.mock.calls.flat().join('')).not.toContain('uploaded_media')
  })

  test('reads lists, links and code as plain text', async () => {
    const { plainText } = await maskedTicketText('- eins\n- [Plan](https://x.test/p)\n\n`code`', config, maskTerms)

    expect(plainText).toBe('- eins\n- Plan (https://x.test/p)\n\ncode')
  })
})

describe('around the ticket', () => {
  test('points the member back at the BFF for PostHog images', () => {
    expect(fromPosthogMarkdown(`![Bild 1](https://eu.posthog.com/uploaded_media/${ID})`, config)).toBe(
      `![Bild 1](/api/feedback/images/${ID})`
    )
    expect(fromPosthogMarkdown('![x](https://elsewhere.test/uploaded_media/abc)', config)).toContain('elsewhere.test')
  })

  test('shows the images to the team as a TipTap note', () => {
    expect(imageNote([ID], config, 'Bilder:').richContent.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'Bilder:' }] },
      { type: 'image', attrs: { src: `https://eu.posthog.com/uploaded_media/${ID}`, alt: 'Bild 1' } },
    ])
  })

  test('reads as plain words where only an excerpt fits, without escapes or blank-paragraph entities', () => {
    expect(plainExcerptText(`## Upload\n\n- **bleibt** bei [99 %](https://x.test)\n\nHaus\\_Sonne\n\n&nbsp;\n\n${own()}`)).toBe(
      'Upload\n\n- bleibt bei 99 % (https://x.test)\n\nHaus_Sonne\n\n🖼'
    )
  })
})
