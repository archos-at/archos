// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { shortReason } from './helpful-documents'

describe('shortReason', () => {
  it.each([
    ['Ein Denkmal braucht eine Bewilligung. Ob es geschützt ist, sagt der Bescheid.', 'Ein Denkmal braucht eine Bewilligung.'],
    ['Der Plan zeigt die Widmung; ohne ihn bleibt sie offen.', 'Der Plan zeigt die Widmung.'],
    ['Nach § 5 Abs. 2 gilt die Höhe. Mehr dazu im Bescheid.', 'Nach § 5 Abs. 2 gilt die Höhe.'],
    ['Ohne Satzende', 'Ohne Satzende'],
  ])('keeps the first sentence of „%s“', (reason, short) => {
    expect(shortReason(reason)).toBe(short)
  })
})
