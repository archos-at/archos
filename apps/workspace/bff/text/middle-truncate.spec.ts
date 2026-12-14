/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_TAIL_LENGTH, distinguishingTailLength, splitForMiddleTruncation } from './middle-truncate'

describe('splitForMiddleTruncation', () => {
  it('keeps the index and the extension of a long drawing name in the tail', () => {
    const name = 'Wohnanlage-Schlosspark_Grundriss_1OG_Index-C.pdf'
    const { head, tail } = splitForMiddleTruncation(name)
    expect(tail).toBe('_1OG_Index-C.pdf')
    expect(tail).toHaveLength(DEFAULT_TAIL_LENGTH)
    expect(head + tail).toBe(name)
  })

  it('tells two Fassungen apart by their tails even when the heads are identical', () => {
    const older = splitForMiddleTruncation('Wohnanlage-Schlosspark_Grundriss_1OG_Index-B.pdf')
    const newer = splitForMiddleTruncation('Wohnanlage-Schlosspark_Grundriss_1OG_Index-C.pdf')
    expect(older.head).toBe(newer.head)
    expect(older.tail).not.toBe(newer.tail)
  })

  it('moves the cut to the nearest word boundary instead of through a word', () => {
    expect(splitForMiddleTruncation('Grundriss_1OG_C.pdf', 12)).toEqual({ head: 'Grundriss', tail: '_1OG_C.pdf' })
    expect(splitForMiddleTruncation('Lageplan_Baufeld-Nord_Rev-C.pdf', 12).tail).toBe('Nord_Rev-C.pdf')
    expect(splitForMiddleTruncation('abcdefghijklmnopqrstuvwxyz', 8).tail).toBe('stuvwxyz')
  })
})

describe('distinguishingTailLength', () => {
  const older = 'Wohnanlage-Schlosspark_Haus-B_Grundriss_1OG_Index_B_2026-09-14.pdf'
  const newer = 'Wohnanlage-Schlosspark_Haus-B_Grundriss_1OG_Index_C_2026-10-02.pdf'

  it('keeps the index and its label when two names differ there', () => {
    const tail = distinguishingTailLength(older, newer)
    expect(splitForMiddleTruncation(older, tail).tail).toBe('Index_B_2026-09-14.pdf')
    expect(splitForMiddleTruncation(newer, distinguishingTailLength(newer, older)).tail).toBe('Index_C_2026-10-02.pdf')
  })
})
