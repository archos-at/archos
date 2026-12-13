/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({}))
vi.mock('@/lib/authz/folder-access', () => ({}))
vi.mock('@/lib/authz/projects', () => ({}))
vi.mock('@/lib/inbound-mail/access', () => ({}))
vi.mock('@/lib/project-parties/party-book', () => ({}))
vi.mock('@/lib/project-topics/repository', () => ({}))
vi.mock('@/lib/organizations/time-zone', () => ({}))

import { attachmentViews, partyWriterOf } from './service'
import type { EntryAttachment, EntryRow } from './repository'

const HIDDEN = '5f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b8c'
const attachment = (overrides: Partial<EntryAttachment>): EntryAttachment => ({
  entryId: 'e',
  position: 1,
  filename: 'S-101_C.pdf',
  disposition: 'filed',
  notFiledReason: null,
  documentId: 'doc-1',
  documentVersionId: null,
  document: { folderId: null, folderPath: '' },
  ...overrides,
})

describe('an entry’s attachments for the reader', () => {
  it('names what the reader may open, and never what was not filed (review D, finding 3)', () => {
    expect(
      attachmentViews(
        [attachment({}), attachment({ position: 2, filename: 'Plan.dwg', disposition: 'not_filed', notFiledReason: 'type_not_accepted', documentId: null, document: null })],
        new Set(),
      ),
    ).toEqual([
      { position: 1, filename: 'S-101_C.pdf', disposition: 'filed', documentId: 'doc-1', folderPath: '', visible: true },
      { position: 2, filename: null, disposition: 'not_filed', notFiledReason: 'type_not_accepted', visible: true },
    ])
  })

  it('keeps the place of one filed where the reader may not look, without its name or ids', () => {
    expect(attachmentViews([attachment({ document: { folderId: HIDDEN, folderPath: 'Vertraulich' } })], new Set([HIDDEN]))).toEqual([
      { position: 1, filename: null, disposition: 'filed', visible: false },
    ])
  })

  it('hides a filed attachment whose document is gone, held or binned', () => {
    expect(attachmentViews([attachment({ document: null })], new Set())).toEqual([{ position: 1, filename: null, disposition: 'filed', visible: false }])
  })
})

describe('whose party a filed e-mail is looked up by', () => {
  const entry = (overrides: Partial<EntryRow['entry']>): EntryRow['entry'] =>
    ({ senderAddress: 'p.weber@statik-weber.at', authorAddress: null, senderTrust: 'external_verified', ...overrides }) as EntryRow['entry']

  it('looks up a verified writer, and the original writer of a forwarded mail', () => {
    expect(partyWriterOf(entry({}))).toBe('p.weber@statik-weber.at')
    expect(partyWriterOf(entry({ senderTrust: 'member_verified', senderAddress: 'm.huber@huber.at', authorAddress: 'p.weber@statik-weber.at' }))).toBe('p.weber@statik-weber.at')
  })

  it('lends no party to a claimed From nobody could check', () => {
    expect(partyWriterOf(entry({ senderTrust: 'external_unverified' }))).toBeNull()
    expect(partyWriterOf(entry({ senderTrust: 'member_unverified', authorAddress: 'p.weber@statik-weber.at' }))).toBeNull()
  })
})
