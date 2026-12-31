import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { FileItem } from '../file-types'
import { noteFollowed, useWithFollowed } from './followed-documents'

const older = { id: 'old', filename: 'Concept.pdf' }
const newer = { id: 'new', filename: 'Concept_v2.pdf' }
const shown = (file: Partial<FileItem>) => renderHook(() => useWithFollowed({ status: 'completed', ...file } as FileItem)).result.current.revision

describe('a document taken over as the next state of another', () => {
  it('names the older one, and is named by it, before the document service has read it', () => {
    noteFollowed(older, newer)
    expect(shown(newer)?.supersedes).toEqual([older])
    expect(shown(older)?.supersededBy).toEqual(newer)
    expect(shown({ id: 'other', filename: 'Other.pdf' })).toBeUndefined()
  })

  it('leaves what the document service says as it is', () => {
    noteFollowed(older, newer)
    const said = { supersededBy: null, supersedes: [{ id: 'first', filename: 'First.pdf' }], suggestion: null, changeSummary: null }
    expect(shown({ ...newer, revision: said })).toBe(said)
  })
})
