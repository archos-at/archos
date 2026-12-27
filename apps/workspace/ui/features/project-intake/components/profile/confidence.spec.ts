// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ProfileEvidence } from '@/lib/project-intake/types'
import { distinctSources } from './confidence'

const doc = (fileName: string, page: number | null = 1): ProfileEvidence => ({ kind: 'document', fileName, page, quote: 'q' })
const person: ProfileEvidence = { kind: 'person', userId: 'u', at: '2026-10-14T08:30:00.000Z' }
const geocoder: ProfileEvidence = { kind: 'geocoder', provider: 'photon', label: 'Wien', resolvedAt: '2026-10-14T08:30:00.000Z' }

describe('distinctSources', () => {
  it('counts a document once however many pages it is quoted on, and never a person', () => {
    expect(distinctSources([doc('Baubeschreibung.pdf', 3), doc('baubeschreibung.PDF', 4), person])).toBe(1)
    expect(distinctSources([doc('Baubeschreibung.pdf'), doc('E-02 Schnitt.pdf'), geocoder])).toBe(3)
  })
})
