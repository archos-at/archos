/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { AUDIT_ACTIONS } from '@/lib/audit/schemas.mjs'

import {
  AGENT_REACHABLE_OPS,
  DOCUMENT_VERSION_EFFECTS,
  DOCUMENT_VERSION_OPS,
  DOCUMENT_VERSION_TRANSITIONS,
  WRITTEN_DOCUMENT_VERSION_STATES,
  findDocumentVersionTransition,
  type DocumentVersionTransition,
} from './lifecycle-types'

const ROWS: readonly DocumentVersionTransition[] = DOCUMENT_VERSION_TRANSITIONS
const WRITE_OR_EDIT = ['project:documents:write', 'project:edit']

const BEFORE_ADR_0222 = [
  { was: 'null:upload', now: [null, 'none', 'upload'], to: 'published', actor: 'human', permission: WRITE_OR_EDIT, alsoRequires: undefined, effects: ['audit', 'eventHint', 'announceNewRevision'] },
  { was: 'null:file', now: [null, 'none', 'file'], to: 'published', actor: 'either', permission: WRITE_OR_EDIT, alsoRequires: 'project:documents:generate', effects: ['ingestPublished', 'audit', 'eventHint', 'announceNewRevision'] },
  { was: 'draft:file', now: ['draft', 'none', 'file'], to: 'published', actor: 'either', permission: WRITE_OR_EDIT, alsoRequires: 'project:documents:generate', effects: ['ingestPublished', 'audit', 'eventHint', 'announceNewRevision'] },
  { was: 'null:create', now: [null, 'none', 'create'], to: 'draft', actor: 'either', permission: WRITE_OR_EDIT, alsoRequires: 'project:documents:generate', effects: ['audit', 'eventHint'] },
  { was: 'draft:update', now: ['draft', 'none', 'update'], to: 'draft', actor: 'either', permission: WRITE_OR_EDIT, alsoRequires: 'project:documents:generate', effects: ['audit', 'eventHint'] },
  { was: 'changes_requested:update', now: ['draft', 'none', 'update'], to: 'draft', actor: 'either', permission: WRITE_OR_EDIT, alsoRequires: 'project:documents:generate', effects: ['audit', 'eventHint'] },
  { was: 'draft:submit', now: ['draft', 'none', 'submit'], to: 'draft', actor: 'either', permission: ['project:edit', 'project:documents:write'], alsoRequires: undefined, effects: ['openReviewInbox', 'audit', 'eventHint'] },
  { was: 'changes_requested:submit', now: ['draft', 'none', 'submit'], to: 'draft', actor: 'either', permission: ['project:edit', 'project:documents:write'], alsoRequires: undefined, effects: ['openReviewInbox', 'audit', 'eventHint'] },
  { was: 'in_review:approve', now: ['draft', 'open', 'approve'], to: 'published', actor: 'human', permission: ['project:edit'], alsoRequires: undefined, effects: ['resolveReviewInbox', 'ingestPublished', 'audit', 'eventHint', 'announceNewRevision'] },
  { was: 'in_review:request_changes', now: ['draft', 'open', 'request_changes'], to: 'draft', actor: 'human', permission: ['project:edit'], alsoRequires: undefined, effects: ['resolveReviewInbox', 'openRevisionTask', 'audit', 'eventHint'] },
  { was: 'in_review:reject', now: ['draft', 'open', 'reject'], to: 'discarded', actor: 'human', permission: ['project:edit'], alsoRequires: undefined, effects: ['resolveReviewInbox', 'audit', 'eventHint'] },
] as const

describe('the transition table is coherent', () => {
  it('has at least one row per declared op', () => {
    for (const op of DOCUMENT_VERSION_OPS) {
      expect(ROWS.some((row) => row.op === op), `op ${op} has no transition row`).toBe(true)
    }
  })

  it('writes only the four stored states, and names only declared effects', () => {
    for (const row of ROWS) {
      expect(WRITTEN_DOCUMENT_VERSION_STATES).toContain(row.to)
      for (const effect of row.effects) expect(DOCUMENT_VERSION_EFFECTS).toContain(effect)
    }
  })

  it('names only audit actions the registry knows', () => {
    for (const row of ROWS) {
      expect(AUDIT_ACTIONS, `${row.op} emits an unregistered action`).toContain(row.auditAction)
    }
  })

  it('never lets a (from, round, op) triple mean two things', () => {
    for (const from of [null, 'draft'] as const) {
      for (const round of ['open', 'none'] as const) {
        for (const op of DOCUMENT_VERSION_OPS) {
          const matches = ROWS.filter((row) => row.from === from && row.op === op && (row.round === 'any' || row.round === round))
          expect(matches.length, `${from}:${round}:${op}`).toBeLessThanOrEqual(1)
        }
      }
    }
  })
})

describe('the table before ADR-0222, row by row', () => {
  for (const old of BEFORE_ADR_0222) {
    it(`keeps ${old.was}: its effects, permission and actor`, () => {
      const [from, round, op] = old.now
      const row = findDocumentVersionTransition(from, round, op)
      expect(row, `${old.was} has no row now`).not.toBeNull()
      expect(row?.to).toBe(old.to)
      expect(row?.actor).toBe(old.actor)
      expect([...(row?.permission ?? [])].sort()).toEqual([...old.permission].sort())
      expect(row?.alsoRequires).toBe(old.alsoRequires)
      expect([...(row?.effects ?? [])].sort()).toEqual([...old.effects].sort())
    })
  }

  it('drops only `publish` of an approved version, which nothing has reached since migration 0249', () => {
    expect(ROWS.some((row) => (row.op as string) === 'publish')).toBe(false)
  })
})

describe('who may do what', () => {
  it('pins the ops the agent can reach: its own drafts, their review round, filing at a person’s request', () => {
    expect([...AGENT_REACHABLE_OPS].sort()).toEqual(['create', 'discard', 'file', 'submit', 'update', 'withdraw'])
  })

  it('lets the agent withdraw or discard only its own work', () => {
    for (const op of ['withdraw', 'discard'] as const) {
      for (const row of ROWS.filter((entry) => entry.op === op)) expect(row.actor, op).toBe('agent_own')
    }
  })

  it('leaves sign-off exactly where it was: approve, request changes and reject a person’s, with project:edit alone', () => {
    for (const op of ['approve', 'request_changes', 'reject'] as const) {
      for (const row of ROWS.filter((entry) => entry.op === op)) {
        expect(row.actor, `${op} must be a human decision`).toBe('human')
        expect([...row.permission], `${op} is reachable with more than project:edit`).toEqual(['project:edit'])
      }
    }
    expect(findDocumentVersionTransition('draft', 'open', 'approve')?.requires.notSubmitter).toBe(true)
    expect(findDocumentVersionTransition('draft', 'open', 'withdraw')?.requires.requesterOrReviewer).toBe(true)
  })

  it('keeps every person-only act a person’s: upload, restore, replacing a draft’s file', () => {
    for (const op of ['upload', 'restore', 'replace_file'] as const) {
      for (const row of ROWS.filter((entry) => entry.op === op)) expect(row.actor, op).toBe('human')
    }
  })

  it('makes a version current only on upload, file and approve', () => {
    expect(new Set(ROWS.filter((row) => row.promotes).map((row) => row.op))).toEqual(new Set(['upload', 'file', 'approve']))
    expect(new Set(ROWS.filter((row) => row.effects.includes('ingestPublished' as never)).map((row) => row.op))).toEqual(
      new Set(['file', 'approve']),
    )
  })

  it('guards currentness exactly where a draft becomes current', () => {
    expect(findDocumentVersionTransition('draft', 'none', 'file')?.requires.current).toBe(true)
    expect(findDocumentVersionTransition('draft', 'open', 'approve')?.requires.current).toBe(true)
    const guarded = ROWS.filter((row) => row.requires.current).map((row) => row.op)
    expect(new Set(guarded)).toEqual(new Set(['file', 'approve']))
  })

  it('never refuses create, update or submit for staleness', () => {
    for (const op of ['create', 'update', 'submit'] as const) {
      for (const row of ROWS.filter((entry) => entry.op === op)) expect(row.requires.current, op).toBeUndefined()
    }
  })

  it('refuses every edit while a round is open: no update, replace or discard row is reachable in review', () => {
    for (const op of ['update', 'replace_file', 'discard', 'submit'] as const) {
      expect(findDocumentVersionTransition('draft', 'open', op), op).toBeNull()
    }
  })

  it('opens a round only on submit, and closes it on approve, request changes, reject and withdraw', () => {
    expect(ROWS.filter((row) => row.roundWrite === 'open').map((row) => row.op)).toEqual(['submit'])
    const closing = ROWS.filter((row) => row.roundWrite && row.roundWrite !== 'open')
    expect(new Set(closing.map((row) => row.op))).toEqual(new Set(['approve', 'request_changes', 'reject', 'withdraw']))
    for (const row of closing) expect(row.round, row.op).toBe('open')
  })

  it('requires a comment on both refusals and on neither approval', () => {
    expect(findDocumentVersionTransition('draft', 'open', 'request_changes')?.requires.comment).toBe(true)
    expect(findDocumentVersionTransition('draft', 'open', 'reject')?.requires.comment).toBe(true)
    expect(findDocumentVersionTransition('draft', 'open', 'approve')?.requires.comment).toBeUndefined()
  })

  it('marks submit as the one round that has to reach somebody', () => {
    expect(new Set(ROWS.filter((row) => row.requires.reviewer).map((row) => row.op))).toEqual(new Set(['submit']))
  })

  it('asks for `project:documents:generate` exactly where a machine may write', () => {
    for (const row of ROWS) {
      const machineWrite = row.actor === 'either' && (row.op === 'create' || row.op === 'update' || row.op === 'file')
      expect(Boolean(row.alsoRequires), `${row.from}:${row.op}`).toBe(machineWrite)
    }
  })
})
