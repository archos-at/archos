import { describe, expect, it } from 'vitest'
import { renderHook } from '@/test-utils'
import { useDraftCopy } from './use-draft-copy'

const nameOf = (part: { position: number; filename: string | null; contentType: string; sizeBytes: number }): string =>
  renderHook(() => useDraftCopy()).result.current.unnamedAttachment(part)

describe('what a part without a filename is called', () => {
  it('leaves out a type that says nothing to a reader', () => {
    expect(nameOf({ position: 4, filename: null, contentType: 'application/octet-stream', sizeBytes: 2_000_000 })).toBe('Unnamed attachment (2 MB)')
  })
})
