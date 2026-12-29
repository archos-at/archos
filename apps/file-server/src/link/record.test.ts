import { expect, test } from 'vitest'
import { lookedAt } from './record.ts'
import type { Outcome } from './wire.ts'

const now = new Date('2026-12-28T18:00:00Z')
const at = now.toISOString()
const seen = (name: string, args: Record<string, unknown>, result: unknown) => lookedAt({ name, arguments: args }, { outcome: 'completed', result } as Outcome, now)

test('a look says where, a search also what for and how much was found', () => {
  expect(seen('list', { folder: 'Projekte', path: 'Lindengasse' }, { total: 4 })).toEqual({ at, did: 'listed', place: 'Projekte/Lindengasse' })
  expect(seen('list', { folder: 'Projekte', name_contains: 'EG' }, { total: 4 })).toEqual({ at, did: 'searched', place: 'Projekte', wording: 'EG', found: 4 })
  expect(seen('glob', { folder: 'Projekte', pattern: '*.dwg' }, { total: 0 })).toEqual({ at, did: 'searched', place: 'Projekte', wording: '*.dwg', found: 0 })
})

test('what left is named file by file: quoted lines, a text, a whole file', () => {
  const quoted = { total: 2, files: [{ path: 'a.pdf', lines: [{ text: 'T30' }] }, { path: 'b.pdf', lines: [] }] }
  expect(seen('grep', { folder: 'Projekte', pattern: 'T30' }, quoted)).toMatchObject({ did: 'searched', found: 2, files: ['a.pdf'] })
  expect(seen('grep', { folder: 'Projekte', path: 'Pläne', pattern: 'T30' }, { total: 1, files: [{ path: 'Pläne/a.pdf', lines: [{ text: 'T30' }] }] })).toEqual({ at, did: 'searched', place: 'Projekte', below: 'Pläne', wording: 'T30', found: 1, files: ['Pläne/a.pdf'] })
  expect(seen('read', { folder: 'Projekte', paths: ['a.pdf', 'b.jpg'] }, { files: [{ path: 'a.pdf', text: [{ text: 'T30' }] }, { path: 'b.jpg', text: [] }] })).toEqual({ at, did: 'read', place: 'Projekte', files: ['a.pdf'] })
  expect(seen('send', { folder: 'Projekte', path: 'a.dwg' }, { path: 'a.dwg', size: 9, sha256: 'x' })).toEqual({ at, did: 'sent', place: 'Projekte/a.dwg', bytes: 9 })
  expect(seen('send', { folder: 'Projekte', path: 'a.dwg', fingerprint: true }, { path: 'a.dwg', size: 9, sha256: 'x' })).toEqual({ at, did: 'listed', place: 'Projekte/a.dwg' })
  expect(seen('save', { folder: 'Projekte', path: 'neu.txt' }, { path: 'neu.txt', size: 9 })).toEqual({ at, did: 'saved', place: 'Projekte/neu.txt', bytes: 9 })
})

test('nothing is noted when nothing was shown', () => {
  expect(lookedAt({ name: 'read', arguments: { folder: 'Projekte' } }, { outcome: 'failed', error: { code: 'refused', message: '' } } as Outcome)).toBeNull()
  expect(seen('read', { folder: 'Projekte', paths: ['b.jpg'] }, { files: [{ path: 'b.jpg', text: [] }] })).toBeNull()
  expect(seen('send', { folder: 'Projekte', path: 'a.dwg' }, { path: 'a.dwg', size: 9 })).toBeNull()
})
