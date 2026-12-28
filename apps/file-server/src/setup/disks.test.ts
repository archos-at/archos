import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { countFiles } from './found.ts'
import { foldersIn, sharesInRegistry, sharesInSamba, trailOf } from './disks.ts'

test('the shares of a Windows server, without its own', () => {
  const listed = String.raw`
HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Services\LanmanServer\Shares
    Projekte    REG_MULTI_SZ    CSCFlags=0\0MaxUses=4294967295\0Path=D:\Daten\Projekte\0Permissions=0\0Remark=\0ShareName=Projekte\0Type=0
    Archiv alt    REG_MULTI_SZ    CSCFlags=0\0Path=E:\Archiv alt\0Type=0
    Verwaltung$    REG_MULTI_SZ    CSCFlags=0\0Path=D:\Verwaltung\0Type=0
    print    REG_MULTI_SZ    CSCFlags=0\0Path=C:\Windows\system32\spool\drivers\0Type=0
`
  expect(sharesInRegistry(listed)).toEqual([
    { name: 'Projekte', path: 'D:\\Daten\\Projekte' },
    { name: 'Archiv alt', path: 'E:\\Archiv alt' },
  ])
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

test('a count leaves out what stays with the office, and stays finished when its time is over', async () => {
  const root = mkdtempSync(join(tmpdir(), 'file-server-count-'))
  for (const folder of ['Huber/Pläne', 'Huber/99_Intern']) mkdirSync(join(root, folder), { recursive: true })
  for (const name of ['a.pdf', 'Thumbs.db', 'Huber/b.pdf', 'Huber/Pläne/c.dwg', 'Huber/99_Intern/Honorar.pdf']) writeFileSync(join(root, name), '')
  const shared = [{ name: 'Projekte', path: root, saves: false }]
  try {
    const whole = countFiles(shared, ['99_intern'], new AbortController().signal, 200)
    await vi.waitFor(() => expect(whole.done).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(whole.shared).toEqual([{ name: 'Projekte', files: 3, folders: ['Huber'], closed: 0, cutShort: false }])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
