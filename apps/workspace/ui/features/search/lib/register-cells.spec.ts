// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { SEARCH_FIXTURE_DOCUMENTS } from '@/app/dev/_fixtures/search'
import type { DocumentHit } from '@/lib/search/search-wire'
import { titleSpan } from './register-cells'
import { visibleRegisterColumns } from './search-sort'

const concept: DocumentHit = SEARCH_FIXTURE_DOCUMENTS[0]!
const drawing: DocumentHit = { ...concept, planNumber: 'EP-03', planIndex: 'C', planDate: '2026-10-14', scale: '1:100', documentType: 'submission_drawing' }

describe('titleSpan', () => {
  const columns = visibleRegisterColumns(null)

  it('keeps a drawing\'s name in its own column', () => {
    expect(titleSpan(columns, drawing)).toBe(1)
  })

  it('stops at the first cell that says something', () => {
    expect(titleSpan(columns, { ...concept, scale: '1:100' })).toBe(2)
  })

  it('leaves the shelf’s mark in its cell, on the office’s shelf and on one’s own', () => {
    const plain: DocumentHit = { ...concept, planDate: null, scale: null, documentType: null, author: null, projectId: null, projectName: null }
    expect(titleSpan(columns, { ...plain, shelf: 'office_shelf' })).toBe(5)
    expect(titleSpan(columns, { ...plain, shelf: 'personal' })).toBe(5)
    expect(titleSpan(columns, { ...plain, shelf: 'project' })).toBe(6)
  })

  it('never runs into the cells before the name', () => {
    expect(titleSpan(['planNumber', 'title'], concept)).toBe(1)
  })
})
