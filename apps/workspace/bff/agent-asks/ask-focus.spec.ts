/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))

import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getAccessibleDocument } from '@/lib/documents/access'
import type { Document } from '@/lib/db/schema/documents'
import {
  findFocusedDocument,
  focusFields,
  projectOfFocus,
  requireFocusFits,
  type FocusedDocument,
} from './ask-focus'

const PROJECT = '44444444-4444-4444-8444-444444444444'
const OTHER = '55555555-5555-4555-8555-555555555555'
const THREAD = 's_11111111_1111_4111_8111_111111111111'
const SESSION = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession

const doc = (over: Partial<FocusedDocument> = {}): FocusedDocument => ({
  id: '66666666-6666-4666-8666-666666666666',
  filename: 'A-101_Grundriss_EG.pdf',
  contentType: 'application/pdf',
  scope: 'project',
  projectId: PROJECT,
  conversationId: null,
  ...over,
})

const thread = (over: Partial<{ conversationId: string; projectId: string | null; personal: boolean }> = {}) => ({
  conversationId: THREAD,
  projectId: PROJECT,
  personal: false,
  ...over,
})

const FRAME = { page: 2, points: [[0.1, 0.1], [0.3, 0.1], [0.3, 0.2], [0.1, 0.2]] as [number, number][] }

beforeEach(() => vi.clearAllMocks())

describe('findFocusedDocument', () => {
  it('reads the document with the person’s own read rights', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(doc() as Document)
    await expect(findFocusedDocument(SESSION, doc().id)).resolves.toMatchObject({ id: doc().id })
    expect(getAccessibleDocument).toHaveBeenCalledWith(SESSION, doc().id, 'read')
  })

  it.each([
    ['missing', new NotFoundError()],
    ['withheld', new ForbiddenError()],
  ])('answers a %s document as not found, naming where to find one', async (_why, error) => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(error)
    await expect(findFocusedDocument(SESSION, doc().id)).rejects.toThrow(/document-list or workspace-search/)
    await expect(findFocusedDocument(SESSION, doc().id)).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('the conversation a focus may be asked in', () => {
  it('takes a project document’s project when the ask names none', () => {
    expect(projectOfFocus(doc())).toBe(PROJECT)
    expect(projectOfFocus(doc({ scope: 'office_shelf', projectId: null }))).toBeUndefined()
    expect(projectOfFocus(null)).toBeUndefined()
  })

  it.each([
    ['a project document in its project', doc(), thread()],
    ['an office shelf document anywhere', doc({ scope: 'office_shelf', projectId: null }), thread({ projectId: OTHER })],
    ['an own document on the personal side', doc({ scope: 'personal', projectId: null }), thread({ projectId: null, personal: true })],
    ['an attachment in its own conversation', doc({ scope: 'session', projectId: null, conversationId: THREAD }), thread()],
  ])('admits %s', (_why, document, where) => {
    expect(() => requireFocusFits(document, where)).not.toThrow()
  })

  it.each([
    ['a project document in another project', doc(), thread({ projectId: OTHER }), /another project/],
    ['a project document outside any project', doc(), thread({ projectId: null, personal: true }), /another project/],
    ['an own document in a project', doc({ scope: 'personal', projectId: null }), thread(), /personal side/],
    ['an own document off the personal side', doc({ scope: 'personal', projectId: null }), thread({ projectId: null }), /personal side/],
    ['an attachment of another conversation', doc({ scope: 'session', projectId: null, conversationId: 's_other' }), thread(), /another conversation/],
  ])('refuses %s, with what to do instead', (_why, document, where, says) => {
    expect(() => requireFocusFits(document, where)).toThrow(ConflictError)
    expect(() => requireFocusFits(document, where)).toThrow(says)
  })
})

describe('focusFields', () => {
  it('names the document and its shelf, and sends the place as the turn’s region', () => {
    expect(focusFields(doc(), { documentId: doc().id, region: FRAME })).toEqual({
      focus_file_name: 'A-101_Grundriss_EG.pdf',
      focus_document_id: doc().id,
      focus_shelf: 'project',
      focus_region: { page: 2, points: FRAME.points, annotation_id: null },
    })
  })

  it('sends an element of a model by its GlobalId', () => {
    const model = doc({ filename: 'Haus-A.ifc' })
    expect(focusFields(model, { documentId: model.id, element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH' } })).toMatchObject({
      focus_file_name: 'Haus-A.ifc',
      focus_element: { global_id: '2O2Fr$t4X7Zf8NOew3FLOH' },
    })
  })

  it('refuses an element of a document that is no model, and says to name a region', () => {
    expect(() => focusFields(doc(), { documentId: doc().id, element: { globalId: '2O2Fr$t4X7Zf8NOew3FLOH' } })).toThrow(
      /Only an IFC model has elements/,
    )
  })

  it('sends a passage of a text file as written', () => {
    const notes = doc({ filename: 'Brandschutz.md', contentType: 'text/markdown' })
    expect(focusFields(notes, { documentId: notes.id, passage: { text: '§ 3 Abs. 2' } })).toMatchObject({
      focus_file_name: 'Brandschutz.md',
      focus_passage: { text: '§ 3 Abs. 2' },
    })
  })

  it('refuses a passage of a document that is no text file', () => {
    expect(() => focusFields(doc(), { documentId: doc().id, passage: { text: '§ 3 Abs. 2' } })).toThrow(/Only a text file/)
  })

  it('sends no region for a question about the whole document', () => {
    expect(focusFields(doc(), { documentId: doc().id })).not.toHaveProperty('focus_region')
  })

  it.each([
    ['office_shelf', 'office_shelf'],
    ['session', 'session'],
    ['personal', null],
  ] as const)('names a %s document’s shelf %s', (scope, shelf) => {
    expect(focusFields(doc({ scope }), { documentId: doc().id }).focus_shelf).toBe(shelf)
  })
})
