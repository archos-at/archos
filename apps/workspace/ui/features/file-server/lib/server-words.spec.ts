import { describe, expect, it } from 'vitest'
import { ApiRequestError } from '@/adapters/api/api-error'
import type { KeptFile } from '@/lib/file-server/wire'
import { ago, INSTALLERS, linkedFolder, serverFixture } from '../fixtures'
import { folderHref, folderOfAddress, placesAbove, wayTo } from './address'
import { installerFor, installLine, kindOfThisMachine } from './installer'
import { toldOf } from './keeping'
import { knownServers, newlyConnected } from './new-server'
import { isAway, linkOf, troubleOf } from './place'
import { readingPercent, readingStage } from './reading'

const PROJECT = '11111111-1111-4111-8111-111111111111'

describe('the address of a folder', () => {
  it.each(['/server/', '/server/2024_017 Lindengasse', '/server/Pläne & Skizzen/100 % fertig/a#b?c'])('leads back to %s', (path) => {
    expect(folderOfAddress(PROJECT, folderHref(PROJECT, path))).toBe(path)
  })

  it('shows a broken address as it stands instead of failing', () => {
    expect(folderOfAddress(PROJECT, `/app/projects/${PROJECT}/files/server/100%`)).toBe('/server/100%')
  })

  it('has the linked folders and every folder on the way above it', () => {
    expect(placesAbove('/server/Lindengasse/Pläne/alt')).toEqual(['/server/', '/server/Lindengasse', '/server/Lindengasse/Pläne'])
    expect(placesAbove('/server/')).toEqual([])
  })

  it('says where below the searched folder a file was found', () => {
    expect(wayTo('/server/L/Pläne/alt/S.pdf', '/server/L')).toBe('Pläne / alt')
    expect(wayTo('/server/L/S.pdf', '/server/L')).toBe('')
  })
})

describe('the program to install', () => {
  it('is the one for Linux on a NAS', () => {
    expect(installerFor('nas', INSTALLERS)?.system).toBe('linux')
    expect(installerFor('nas', INSTALLERS.slice(0, 1))).toBeNull()
  })

  it('runs in one line only when the script is the published one', () => {
    const line = (kind: 'windows' | 'macos' | 'linux') => installLine(kind, installerFor(kind, INSTALLERS)!)!
    for (const kind of ['windows', 'macos', 'linux'] as const) {
      expect(line(kind)).not.toContain('\n')
      expect(line(kind).indexOf('5c5c')).toBeLessThan(line(kind).lastIndexOf(kind === 'windows' ? 'powershell' : 'sh install'))
    }
    expect(line('macos')).toContain('shasum -a 256')
    expect(line('linux')).toContain('sha256sum')
  })

  it('has no line where the release has no script', () => {
    expect(installLine('linux', { ...INSTALLERS[2], script: null })).toBeNull()
  })

  it.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macos'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'linux'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Mozilla/5.0 (Linux; Android 15)', 'windows'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'windows'],
  ])('starts with the system of this machine, or with Windows: %s', (agent, kind) => {
    expect(kindOfThisMachine(agent)).toBe(kind)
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

describe('what became of the files', () => {
  const file = (status: KeptFile['status'], name: string): KeptFile => ({ path: `/server/${name}`, name, status, documentId: null })
  it('is said once for each thing that happened', () => {
    expect(toldOf([file('failed', 'c'), file('kept', 'a'), file('kept', 'b')], (sentence, { count, name }) => `${sentence} ${count} ${name}.`)).toBe('place.kept 2 a. place.keptFailed 1 c.')
  })
})
