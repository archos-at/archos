/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { Document } from '@/lib/db/schema/documents'

import { annotatable } from './annotation-access'

const of = (scope: string) => ({ scope }) as Document

describe('which documents carry Anmerkungen', () => {
  it('not a document of Meine Ablage', () => {
    expect(annotatable(of('personal'))).toBe(false)
  })
})
