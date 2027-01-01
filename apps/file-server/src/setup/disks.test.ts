import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { foldersIn, officeShares, sharesInSamba, trailOf } from './disks.ts'

test('the shares of a Windows server, without its own', () => {
  const [projects, old] = [{ name: 'Projekte', path: 'D:\\0815 Haus' }, { name: 'Büro alt', path: 'e:\\Archiv alt' }]
  expect(officeShares([projects, { name: 'Verwaltung$', path: 'D:\\Verwaltung' }, old, { name: 'print', path: 'C:\\Windows\\system32\\spool\\drivers' }, { name: 'Drucker', path: 'HP LaserJet,LocalsplOnly' }])).toEqual([projects, old])
})

test('the shares of a Samba server', () => {
  const settings = '[global]\n  path = /tmp\n[homes]\n  path = /home/%S\n[Projekte]\n  comment = x\n  path = /srv/Projekte\n; path = /srv/alt\n[Archiv]\npath=/mnt/raid/Archiv\n'
  expect(sharesInSamba(settings)).toEqual([
    { name: 'Projekte', path: '/srv/Projekte' },
    { name: 'Archiv', path: '/mnt/raid/Archiv' },
  ])
})

test('folders come in the order people count in, hidden ones do not', async () => {
  const root = mkdtempSync(join(tmpdir(), 'file-server-disks-'))
  for (const name of ['Projekt 10', 'Projekt 9', 'Ämter', '.git', '#recycle', '@eaDir', '$RECYCLE.BIN']) mkdirSync(join(root, name))
  try {
    expect((await foldersIn(root)).folders.map(({ name }) => name)).toEqual(['Ämter', 'Projekt 9', 'Projekt 10'])
    await expect(foldersIn(join(root, 'none'))).rejects.toMatchObject({ kind: 'folder_missing' })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  expect(trailOf('/srv/Projekte').map(({ name }) => name)).toEqual(['/', 'srv', 'Projekte'])
})
