/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { selectServedVersion, versionSelectorSchema, type ServableDocument } from './served-version'

const document = (overrides: Partial<ServableDocument> = {}): ServableDocument => ({
  fileId: 'file-current',
  contentType: 'application/pdf',
  versionId: 'v-2',
  status: 'completed',
  authoredBy: 'user',
  screeningOutcome: 'clean',
  contentHash: 'h2',
  screenedHash: 'h2',
  ...overrides,
})

const version = (number: number, state: DocumentVersion['state'], overrides: Partial<DocumentVersion> = {}) =>
  ({
    id: `v-${number}`,
    versionNumber: number,
    state,
    fileId: `file-${number}`,
    contentType: 'application/pdf',
    contentHash: `h${number}`,
    screenedHash: `h${number}`,
    ...overrides,
  }) as DocumentVersion

const HISTORY = [version(1, 'superseded'), version(2, 'published'), version(3, 'draft', { screenedHash: null })]

describe('selectServedVersion', () => {
  it('serves the current version by default and names the newer draft', () => {
    const answer = selectServedVersion(document(), HISTORY)
    expect(answer).toMatchObject({
      kind: 'served',
      served: {
        versionId: 'v-2',
        versionNumber: 2,
        isCurrent: true,
        fileId: 'file-2',
        newerDraft: { versionId: 'v-3', versionNumber: 3, versionState: 'draft' },
        versionCount: 3,
      },
    })
  })

  it('serves an older version by number with its own bytes and says it is not current', () => {
    const answer = selectServedVersion(document(), HISTORY, { number: 1 })
    expect(answer).toMatchObject({
      kind: 'served',
      served: { versionId: 'v-1', fileId: 'file-1', contentHash: 'h1', isCurrent: false, current: { versionNumber: 2 } },
    })
  })

  it('serves a version by its exact id', () => {
    expect(selectServedVersion(document(), HISTORY, { id: 'v-3' })).toMatchObject({ served: { versionNumber: 3, versionState: 'draft' } })
  })

  it('serves the newest open draft when nothing is published and the document holds no file of its own', () => {
    const answer = selectServedVersion(document({ versionId: null, fileId: null }), [version(1, 'draft')])
    expect(answer).toMatchObject({ served: { versionId: 'v-1', isCurrent: false, current: null } })
  })

  it('refuses a version the document does not have, rather than serving another one', () => {
    expect(selectServedVersion(document(), HISTORY, { number: 9 })).toEqual({ kind: 'refused', reason: 'no_such_version' })
  })

  it("refuses an older upload whose own bytes never passed screening, which the person's held exemption never opens for a model", () => {
    const held = [version(1, 'superseded', { screenedHash: null }), version(2, 'published')]
    expect(selectServedVersion(document(), held, { number: 1 })).toEqual({ kind: 'refused', reason: 'version_held' })
  })

  it('serves the published item, not a draft forked from it, when no row is marked published (#2613 review)', () => {
    const legacy = document({ versionId: null, fileId: 'file-item', contentHash: 'h-item', screenedHash: 'h-item' })
    const answer = selectServedVersion(legacy, [version(1, 'draft', { fileId: 'file-draft', screenedHash: null })])
    expect(answer).toMatchObject({
      kind: 'served',
      served: { fileId: 'file-item', versionState: 'unversioned', isCurrent: true, newerDraft: { versionNumber: 1 } },
    })
  })

  it('takes the newest published row as current when the pointer is missing, never an open draft', () => {
    const answer = selectServedVersion(document({ versionId: null }), [version(1, 'published'), version(2, 'draft', { screenedHash: null })])
    expect(answer).toMatchObject({ kind: 'served', served: { versionId: 'v-1', isCurrent: true, newerDraft: { versionNumber: 2 } } })
  })

  it('serves a version an agent wrote as written, before any reading (#2556)', () => {
    const agentFile = document({ versionId: 'v-1', authoredBy: 'agent', status: 'pending', contentHash: 'h1', screenedHash: 'h1', screeningOutcome: null })
    expect(selectServedVersion(agentFile, [version(1, 'published')])).toMatchObject({ kind: 'served' })
  })

  it("holds a person's upload onto the agent's document until a verdict passes its bytes", () => {
    const history = [version(1, 'superseded'), version(2, 'published', { screenedHash: null })]
    const uploaded = document({ authoredBy: 'agent', status: 'pending', screenedHash: 'h1', screeningOutcome: null })
    expect(selectServedVersion(uploaded, history)).toMatchObject({ kind: 'refused', reason: 'version_held' })
    expect(selectServedVersion(uploaded, history, { number: 1 })).toMatchObject({ kind: 'refused', reason: 'version_held' })

    const screened = document({ authoredBy: 'agent', screeningOutcome: 'clean' })
    expect(selectServedVersion(screened, [version(1, 'superseded'), version(2, 'published')])).toMatchObject({ kind: 'served' })
  })

  it('names a file with no version row as unversioned', () => {
    expect(selectServedVersion(document({ versionId: null }), [])).toMatchObject({
      served: { versionId: null, versionState: 'unversioned', fileId: 'file-current' },
    })
  })
})

describe('versionSelectorSchema', () => {
  it('reads v<n> as a number and a uuid as an id', () => {
    expect(versionSelectorSchema.parse('v3')).toEqual({ number: 3 })
    const id = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'
    expect(versionSelectorSchema.parse(id)).toEqual({ id })
  })

  it('refuses anything else', () => {
    for (const raw of ['v0', '3', 'V3', 'v3a', 'latest', '']) expect(versionSelectorSchema.safeParse(raw).success).toBe(false)
  })
})
