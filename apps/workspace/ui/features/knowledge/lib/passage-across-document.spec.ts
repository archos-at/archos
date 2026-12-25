// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { findPassagePage, passageScanOrder } from './passage-across-document'
import type { TextChunk } from './passage-highlight'

const CHAR_WIDTH = 6

const pageOf = (text: string): TextChunk[] => {
  const chunks: TextChunk[] = []
  let x = 0
  for (const word of text.split(' ')) {
    chunks.push({ text: word, x, y: 0, width: word.length * CHAR_WIDTH, height: 12 })
    x += (word.length + 1) * CHAR_WIDTH
  }
  return chunks
}

const FILLER = 'Allgemeine Bestimmungen über den Anwendungsbereich dieser Richtlinie.'
const PASSAGE = 'Fluchtwege müssen eine lichte Breite von mindestens 1,20 m aufweisen.'

describe('passageScanOrder', () => {
  it('walks outward from the cited page and skips the pages the near search already read (#1872)', () => {
    expect(passageScanOrder(5, 9, [3, 4, 5, 6, 7])).toEqual([8, 2, 9, 1])
  })

  it('reads the document from its first page when no page is cited', () => {
    expect(passageScanOrder(null, 4, [])).toEqual([1, 2, 3, 4])
  })

  it('treats a cited page outside the document as no page', () => {
    expect(passageScanOrder(40, 3, [])).toEqual([1, 2, 3])
  })
})

describe('findPassagePage', () => {
  it('finds a passage that sits far from the cited page, so the viewer can still mark it (#1872)', async () => {
    const texts = new Map<number, string>([[1, FILLER], [2, FILLER], [3, FILLER], [4, PASSAGE]])
    const read = vi.fn(async (page: number) => pageOf(texts.get(page) ?? ''))

    await expect(findPassagePage(passageScanOrder(1, 4, []), read, PASSAGE)).resolves.toBe(4)
  })

  it('answers null when no page holds the passage, which is when the viewer says so', async () => {
    const read = async () => pageOf(FILLER)

    await expect(findPassagePage([1, 2, 3], read, PASSAGE)).resolves.toBeNull()
  })

  it('reads on past a page whose text cannot be read', async () => {
    const read = async (page: number) => {
      if (page === 1) throw new Error('broken text layer')
      return pageOf(PASSAGE)
    }

    await expect(findPassagePage([1, 2], read, PASSAGE)).resolves.toBe(2)
  })

  it('stops reading once the viewer moved on', async () => {
    const read = vi.fn(async () => pageOf(FILLER))

    await expect(findPassagePage([1, 2, 3], read, PASSAGE, () => true)).resolves.toBeNull()
    expect(read).not.toHaveBeenCalled()
  })
})
