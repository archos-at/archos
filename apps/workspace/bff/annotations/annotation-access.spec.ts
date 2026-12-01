/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('server-only', () => ({}))

import { annotatable } from './annotation-access'

const of = (scope: string) => ({ scope }) as Document

describe('which documents carry Anmerkungen', () => {
  it('a drawing uploaded into a chat, so the agent can mark what it found on it', () => {
    expect(annotatable(of('session'))).toBe(true)
  })

  it('a project document and an office shelf document', () => {
    expect(annotatable(of('project'))).toBe(true)
    expect(annotatable(of('office_shelf'))).toBe(true)
  })

  it('not a document of Meine Ablage', () => {
    expect(annotatable(of('personal'))).toBe(false)
  })
})
