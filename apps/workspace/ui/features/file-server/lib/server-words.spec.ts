import { describe, expect, it } from 'vitest'
import { ApiRequestError } from '@/adapters/api/api-error'
import type { KeptFile } from '@/lib/file-server/wire'
import { serverHref } from '@/shared/navigation/server-href'
import { ago, linkedFolder, listing, PLANS, serverFixture } from '../fixtures'
import { placeOfAddress, placesAbove, wayTo } from './address'
import { keptInTurn, standingOf, toldOf, whereaboutsOf, type Keeping } from './keeping'
import { knownServers, newlyConnected } from './new-server'
import { namedLike } from './named-like'
import { isAway, linkOf, troubleOf } from './place'
import { readingPercent, readingStage } from './reading'

const PROJECT = '11111111-1111-4111-8111-111111111111'

describe('the address of a folder', () => {
  it.each(['/server/', '/server/2024_017 Lindengasse', '/server/Pläne & Skizzen/100 % fertig/a#b?c'])('leads back to %s', (path) => {
    expect(placeOfAddress(PROJECT, serverHref(PROJECT, path))).toEqual({ folder: path, file: null })
  })

  it('shows a broken address as it stands instead of failing', () => {
    expect(placeOfAddress(PROJECT, `/app/projects/${PROJECT}/files/server/100%`).folder).toBe('/server/100%')
  })

  it.each([
    ['/server/Lindengasse/Pläne/EG 1.100.pdf', '/server/Lindengasse/Pläne'],
    ['/server/Lindengasse/Einreichung.DWG', '/server/Lindengasse'],
  ])('leads to a file over its folder: %s', (file, folder) => {
    expect(placeOfAddress(PROJECT, serverHref(PROJECT, file))).toEqual({ folder, file })
  })

  it.each(['/server/Lindengasse/1.OG', '/server/Stand 12.11.2026', '/server/Plan.pdf'])('takes no folder for a file: %s', (folder) => {
    expect(placeOfAddress(PROJECT, serverHref(PROJECT, folder)).file).toBeNull()
  })

  it('has the linked folder and every folder on the way above it', () => {
    expect(placesAbove('/server/Lindengasse/Pläne/alt')).toEqual(['/server/Lindengasse', '/server/Lindengasse/Pläne'])
    expect(placesAbove('/server/Lindengasse')).toEqual([])
  })

  it('says where below the searched folder a file was found', () => {
    expect(wayTo('/server/L/Pläne/alt/S.pdf', '/server/L')).toBe('Pläne / alt')
    expect(wayTo('/server/L/S.pdf', '/server/L')).toBe('')
  })
})

describe('the server that was waited for', () => {
  const old = serverFixture({ connectedAt: ago(500) })
  it('is a new one, or a known one that was connected again', () => {
    const known = knownServers([old])
    expect(newlyConnected([old], known)).toBeNull()
    expect(newlyConnected([old, serverFixture({ id: 'new' })], known)?.id).toBe('new')
    expect(newlyConnected([{ ...old, connectedAt: ago(0) }], known)?.id).toBe(old.id)
  })
})

describe('the reading', () => {
  const reading = { files: 200, read: 199, withoutText: 20, waiting: 1 }
  it('is done only when nothing waits any more', () => {
    expect([readingStage(null), readingStage({ files: 0, read: 0, withoutText: 0, waiting: 0 }), readingStage(reading), readingStage({ ...reading, read: 200, waiting: 0 })]).toEqual(['none', 'none', 'going', 'done'])
    expect(readingPercent({ ...reading, files: 1000, read: 999 })).toBe(99)
  })
})

describe('what is wrong with a folder', () => {
  const refused = (status: number, reason: string | null) => new ApiRequestError('no', status, reason ?? undefined)
  it('tells a server that is away from a folder that is gone', () => {
    expect([null, refused(503, 'server_away'), refused(503, 'folder_unreachable'), refused(404, 'folder_gone'), refused(404, 'not_found'), refused(500, null), new Error('x')].map(troubleOf)).toEqual([
      null, 'away', 'away', 'gone', 'gone', 'other', 'other',
    ])
  })

  it('goes by the linked folder the path lies in, not by one that begins alike', () => {
    const folders = [linkedFolder({ path: '/server/Lind' }), linkedFolder({ path: '/server/Lindengasse' })]
    expect(linkOf('/server/Lindengasse/Pläne', folders)?.path).toBe('/server/Lindengasse')
    expect(linkOf('/server/Linde', folders)).toBeNull()
  })

  it('is away when the server or its drive is', () => {
    expect([linkedFolder(), linkedFolder({ connected: false }), linkedFolder({ problem: 'unreachable' })].map(isAway)).toEqual([false, true, true])
  })
})

describe('where a file stands in the project', () => {
  const before = { path: '/server/L/S-101.pdf', kind: 'file' as const, size: 10, modified: '2026-12-01T08:00:00Z' }
  const after = { ...before, size: 12, modified: '2026-12-20T08:00:00Z', in_project: { document_id: 'd1', newer: true } }
  const filed: KeptFile = { path: before.path, name: 'S-101.pdf', status: 'kept', documentId: 'd1' }
  const keeping = (file?: KeptFile): Keeping => ({ running: new Set(), results: new Map(file ? [[file.path, { file, size: before.size, modified: before.modified }]] : []), keep: () => Promise.resolve(), keepFolder: () => Promise.resolve(), chooseFor: () => undefined })

  it('is what this page filed, until the server has another state of the file', () => {
    expect(standingOf(before, keeping(filed))).toMatchObject({ inProject: { document_id: 'd1', newer: false }, keep: null })
    expect(standingOf(after, keeping(filed))).toMatchObject({ inProject: { newer: true }, keep: expect.any(Function) })
  })

  it('is what the server says for who may not file anything', () => {
    expect(standingOf(after, null)).toEqual({ inProject: after.in_project, running: false, problem: null, keep: null, keepElsewhere: null })
  })

  it('is a failure only of the state that failed', () => {
    const failed = keeping({ ...filed, status: 'failed', documentId: null, problem: 'empty' })
    expect([standingOf(before, failed).problem, standingOf(after, failed).problem]).toEqual(['empty', null])
  })

  it('is what it was before once the copy was taken back, also in a list read meanwhile', () => {
    const { results, ...rest } = keeping(filed)
    const undone = { ...rest, results: new Map([...results].map(([path, one]) => [path, { ...one, undone: true }])) }
    for (const entry of [before, { ...before, in_project: { document_id: 'd1', newer: false } }]) {
      expect(standingOf(entry, undone)).toMatchObject({ inProject: null, keep: expect.any(Function), keepElsewhere: expect.any(Function) })
    }
    expect(standingOf({ ...before, in_project: { document_id: 'd2', newer: false } }, undone).inProject).toMatchObject({ document_id: 'd2' })
  })
})

describe('the rows shown while the server still searches', () => {
  it('are the known files with every word in the name, in any order, the newest first', () => {
    expect(namedLike(listing(PLANS), 'index schnitt')?.entries.map(({ path }) => path.slice(-11))).toEqual(['Index-D.pdf', 'Index-C.pdf'])
    expect(namedLike(listing(PLANS), 'Fassade')).toBeNull()
  })
})

describe('copying many', () => {
  const answer = (paths: string[]): KeptFile[] => paths.map((path) => ({ path, name: path, status: 'kept', documentId: path }))
  const PATHS = Array.from({ length: 23 }, (_, at) => `${at}`)

  it('goes a few at a time and tells of each part', async () => {
    const told: number[] = []
    expect(await keptInTurn(PATHS, async (some) => answer(some), (some) => told.push(some.length))).toHaveLength(23)
    expect(told).toEqual([10, 10, 3])
  })

  it('keeps what arrived when the rest does not, and is a failure where nothing did', async () => {
    let asked = 0
    const breaksOff = async (some: string[]) => {
      if ((asked += 1) > 1) throw new Error('offline')
      return answer(some)
    }
    const files = await keptInTurn(PATHS, breaksOff, () => undefined)
    expect(files.map(({ status }) => status)).toEqual([...Array(10).fill('kept'), ...Array(13).fill('failed')])
    await expect(keptInTurn(PATHS, breaksOff, () => undefined)).rejects.toThrow('offline')
  })
})

describe('where copies went', () => {
  const copy = (folderId: string | null, path: string, isNew = false): KeptFile => ({ path, name: 'a', status: 'kept', documentId: 'd', filedIn: { folderId, path, isNew } })
  it.each([
    ['nothing new', [{ ...copy('f', 'Pläne'), status: 'new_version' as const }], undefined, null],
    ['one folder', [copy('f', 'Pläne'), copy('f', 'Pläne')], undefined, { at: 'folder', folder: 'Pläne' }],
    ['a new folder', [copy('f', 'Pläne', true)], undefined, { at: 'newFolder', folder: 'Pläne' }],
    ['the top', [copy(null, '')], undefined, { at: 'top' }],
    ['several', [copy('f', 'Pläne'), copy('g', 'Statik')], undefined, { at: 'several', count: 2 }],
    ['the chosen one', [{ ...copy('f', ''), filedIn: undefined }], 'Einreichung', { at: 'folder', folder: 'Einreichung' }],
  ])('is said for %s', (_, files, chosen, expected) => expect(whereaboutsOf(files, chosen)).toEqual(expected))
})

describe('what became of the files', () => {
  const file = (status: KeptFile['status'], name: string): KeptFile => ({ path: `/server/${name}`, name, status, documentId: null })
  it('is said once for each thing that happened', () => {
    expect(toldOf([file('failed', 'c'), file('kept', 'a'), file('kept', 'b')], (sentence, { count, name }) => `${sentence} ${count} ${name}.`)).toBe('place.kept 2 a. place.keptFailed 1 c.')
  })
})
