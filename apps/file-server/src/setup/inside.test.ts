import { mkdirSync, mkdtempSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { foldersIn } from './disks.ts'
import { lookInside } from './inside.ts'

vi.mock('./disks.ts', async (original) => {
  const actual = await original<typeof import('./disks.ts')>()
  return { ...actual, foldersIn: vi.fn(actual.foldersIn) }
})

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

function holding(days: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'file-server-inside-'))
  roots.push(root)
  for (const [name, day] of Object.entries(days)) {
    mkdirSync(join(root, name))
    utimesSync(join(root, name), new Date(day), new Date(day))
  }
  return root
}

test('the latest is where somebody worked last, and the highest number where all are of one day', async () => {
  expect(await lookInside(holding({ '2024_017 Lindengasse': '2025-05-02', '2025_003 Neubaugasse': '2025-03-01', '2025_004 Schule': '2025-03-01' }))).toEqual({ folders: 3, latest: '2024_017 Lindengasse', projects: true })
  expect((await lookInside(holding({ '2024_9 A': '2025-03-01', '2024_17 B': '2025-03-01', '2024_10 C': '2025-03-01' })))?.latest).toBe('2024_17 B')
})

test('most names must carry a number for a folder to hold projects', async () => {
  const day = '2025-03-01'
  expect((await lookInside(holding({ 'P-017 Lindengasse': day, 'P-018 Huber': day, Vorlagen: day })))?.projects).toBe(true)
  expect((await lookInside(holding({ '2024': day, Vorlagen: day, Bibliothek: day })))?.projects).toBe(false)
  expect(await lookInside(holding({}))).toEqual({ folders: 0, latest: null, projects: false })
})

test('a folder that cannot be opened, or does not answer, holds nothing up', async () => {
  expect(await lookInside('/nowhere/at/all')).toBeNull()
  vi.mocked(foldersIn).mockReturnValueOnce(new Promise(() => {}))
  expect(await lookInside('/on/a/sleeping/disk', 5)).toBeNull()
})
