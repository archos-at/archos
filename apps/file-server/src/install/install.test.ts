import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { renewedUnit, unit } from './linux.ts'
import { daemon } from './macos.ts'
import { placesOn } from './places.ts'
import { refuseAnother, servedFolder } from './served.ts'
import { quoted, task } from './windows.ts'
import { WINDOWS_SCRIPTS } from './windows-scripts.ts'

const home = '/home/anna'
const linux = placesOn('machine', { platform: 'linux', env: {}, home })
const places = { program: '/opt/file-server/file-server', dataFolder: '/var/lib/file-server' }

describe('where it is put', () => {
  test('for the whole computer', () => {
    expect(linux).toEqual({ ...places, service: '/etc/systemd/system/file-server.service', shortcut: '/usr/local/bin/file-server' })
    expect(placesOn('machine', { platform: 'win32', env: { ProgramFiles: 'C:\\Program Files' }, home })).toMatchObject({
      program: expect.stringMatching(/^C:\\Program Files\\[^\\]+\\File Server\\file-server\.exe$/),
      dataFolder: expect.stringMatching(/^C:\\Program Files\\[^\\]+\\File Server\\data$/),
    })
  })

  test('for one person', () => {
    expect(placesOn('person', { platform: 'linux', env: {}, home })).toEqual({
      program: '/home/anna/.local/lib/file-server/file-server',
      dataFolder: '/home/anna/.local/share/file-server',
      service: '/home/anna/.config/systemd/user/file-server.service',
      shortcut: '/home/anna/.local/bin/file-server',
    })
  })
})

const hasAnalyzer = (() => {
  try {
    execFileSync('systemd-analyze', ['--version'])
    return true
  } catch {
    return false
  }
})()

describe('the unit', () => {
  test('may write only its own data and the folders with saving allowed', () => {
    const reading = unit({ scope: 'machine', places, folders: [{ path: '/srv/Archiv', saves: false }] })
    expect(reading).toMatch(/^ReadWritePaths="-\/var\/lib\/file-server"$/m)
    expect(reading).not.toContain('CAP_DAC_OVERRIDE')
    const saving = unit({ scope: 'machine', places, folders: [{ path: '/srv/Projekte 100% "neu"', saves: true }] })
    expect(saving).toContain('ReadWritePaths="-/var/lib/file-server" "-/srv/Projekte 100%% \\"neu\\""')
    expect(saving).toContain('CapabilityBoundingSet=CAP_DAC_READ_SEARCH CAP_DAC_OVERRIDE')
  })

  test('has a /tmp of its own unless a folder is shared from there', () => {
    const of = (path: string) => unit({ scope: 'machine', places, folders: [{ path, saves: false }] })
    expect(of('/srv/tmp/Projekte')).toContain('PrivateTmp=yes')
    expect(of('/tmp/Projekte')).not.toContain('PrivateTmp')
    expect(of('/var/tmp/Projekte')).not.toContain('PrivateTmp')
  })

  test.runIf(hasAnalyzer)('is understood by systemd', () => {
    const folder = mkdtempSync(join(tmpdir(), 'unit-'))
    try {
      for (const scope of ['machine', 'person'] as const) {
        const path = join(folder, 'file-server.service')
        writeFileSync(path, unit({ scope, places: { ...places, program: '/usr/bin/true' }, folders: [{ path: '/srv/Büro Pläne 100%', saves: true }], lingers: true }))
        const said = execFileSync('systemd-analyze', ['verify', ...(scope === 'person' ? ['--user'] : []), path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
        expect(said).toBe('')
      }
    } finally {
      rmSync(folder, { recursive: true })
    }
  })
})

describe('an installed service', () => {
  const content = { scope: 'machine', places, folders: [{ path: '/srv/Projekte', saves: false }] } as const

  test('keeps its unit, and so keeps running, unless it may write somewhere else', () => {
    const before = unit(content)
    expect(renewedUnit(before, { ...content, folders: [...content.folders, { path: '/srv/Archiv', saves: false }] })).toBeNull()
    expect(renewedUnit(before, { ...content, folders: [{ path: '/srv/Projekte', saves: true }] })).toContain('"-/srv/Projekte"')
    expect(renewedUnit(unit({ ...content, scope: 'person' }), { ...content, scope: 'person', folders: [{ path: '/srv/Projekte', saves: true }] })).toBeNull()
    expect(renewedUnit(null, content)).toBeNull()
  })

  test.each([
    ['linux', (dataFolder: string) => unit({ ...content, places: { ...places, dataFolder } })],
    ['darwin', (dataFolder: string) => daemon({ ...places, dataFolder })],
  ] as const)('names its data folder on %s, and no command given another one touches it', (platform, written) => {
    const folder = mkdtempSync(join(tmpdir(), 'served-'))
    const service = join(folder, 'file-server.service')
    try {
      expect(servedFolder({ service }, platform)).toBeNull()
      const dataFolder = '/srv/R&D 100% "neu"'
      writeFileSync(service, written(dataFolder))
      expect(servedFolder({ service }, platform)).toBe(dataFolder)
      if (platform !== process.platform) return
      expect(() => refuseAnother({ service, dataFolder })).not.toThrow()
      expect(() => refuseAnother({ service, dataFolder: '/tmp/other' })).toThrow(expect.objectContaining({ kind: 'another_service' }))
    } finally {
      rmSync(folder, { recursive: true })
    }
  })
})

test('the task starts with Windows, is looked after every minute and never ends by itself', () => {
  const own = task({ program: 'C:\\Program Files\\A & B\\file-server.exe', dataFolder: 'D:\\Daten' }, null)
  expect(own).toContain('<BootTrigger><Enabled>true</Enabled></BootTrigger>')
  expect(own).toContain('<Interval>PT1M</Interval>')
  expect(own).toContain('<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>')
  expect(own).toContain('<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>')
  expect(own).toContain('<UserId>S-1-5-18</UserId>')
  expect(own).toContain('<Command>C:\\Program Files\\A &amp; B\\file-server.exe</Command><Arguments>supervise --data "D:\\Daten"</Arguments>')
  expect(task({ program: 'x', dataFolder: 'y' }, 'BUERO\\dienst')).toContain('<UserId>BUERO\\dienst</UserId><LogonType>Password</LogonType><RunLevel>LeastPrivilege</RunLevel>')
})

test('the scripts take every value from the environment', () => {
  for (const script of Object.values(WINDOWS_SCRIPTS)) {
    expect(script).not.toMatch(/undefined|\[object/)
    expect(script).not.toContain('`')
  }
})

test('the daemon runs with the Mac and names its data folder', () => {
  const written = daemon({ program: '/usr/local/lib/file-server/file-server', dataFolder: '/Library/Application Support/R&D/File Server' })
  expect(written).toContain('<key>KeepAlive</key><true/>')
  expect(written).toContain('<string>/Library/Application Support/R&amp;D/File Server</string>')
})

test('arguments survive Windows’ own reading of a command line', () => {
  expect(['setup', 'C:\\Büro Pläne\\', 'a"b', ''].map(quoted)).toEqual(['setup', '"C:\\Büro Pläne\\\\"', '"a\\"b"', '""'])
})
