import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readConfig, writeConfig } from '../config/config.ts'
import { machineId } from '../config/machine.ts'
import { startedAsAdministrator } from './macos-administrator.ts'
import { quotedForShell, takenOver } from './macos.ts'
import { placesOn } from './places.ts'

let root = ''
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'on a mac ')))
  vi.stubEnv('PATH', `${root}${delimiter}${process.env.PATH}`)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

/** One of the Mac's own programs, played by a script that notes what it was asked. */
function plays(command: string, script: string): () => string {
  const path = join(root, command)
  writeFileSync(path, `#!/bin/sh\necho "$@" >> "$0.asked"\n${script}\n`)
  chmodSync(path, 0o755)
  return () => readFileSync(`${path}.asked`, 'utf8')
}

describe.skipIf(process.platform === 'win32')('the setup of an app, asked for as administrator', () => {
  const program = (script: string): string[] => {
    const path = join(root, "Büro's setup")
    writeFileSync(path, script)
    return [path, 'setup', '--no-browser']
  }

  test('answers the address of its page and goes on by itself, whatever its path is called', async () => {
    const asked = plays('osascript', 'for given in "$@"; do before=$line; line=$question; question=$given; done; exec sh -c "$line"')
    const args = program(`console.log('Öffnen Sie:\\n\\n  http://127.0.0.1:50123/' + process.argv.slice(2).join('.') + '\\n\\nDie Adresse gilt'); setTimeout(() => {}, 300)`)
    expect(await startedAsAdministrator(args, 'Mit diesem Mac starten?')).toBe('http://127.0.0.1:50123/setup.--no-browser')
    expect(asked()).toMatch(/with administrator privileges[\s\S]*Mit diesem Mac starten\?/)
  })

  test('is left to the person’s own rights when they say no', async () => {
    plays('osascript', 'echo "execution error: User canceled. (-128)" >&2; exit 1')
    expect(await startedAsAdministrator(program(''), 'Mit diesem Mac starten?')).toBeNull()
  })
})

describe.skipIf(process.platform === 'win32')('a copy somebody set up for themselves, asked to serve the whole computer', () => {
  const connection = (organizationName: string) => ({ workspace: 'https://office.example', token: 'k'.repeat(64), organizationName, connectedAt: '2026-12-28T12:00:00.000Z' })
  function installed() {
    const own = placesOn('person', { platform: 'darwin', env: {}, home: join(root, 'eva') })
    const everybody = join(root, 'Library/File Server')
    mkdirSync(dirname(own.program), { recursive: true })
    writeFileSync(own.program, '')
    writeConfig(own.dataFolder, { connection: connection('Berger Architekten'), folders: [{ name: 'Projekte', path: '/Volumes/Projekte', saves: false }], hidden: ['Honorar'], proxy: null })
    return { own, everybody, launchctl: plays('launchctl', '[ "$1" = bootout ]') }
  }

  test('ends first, and its connection, folders, hidden names and identity move', async () => {
    const { own, everybody, launchctl } = installed()
    const [settings, id] = [readConfig(own.dataFolder), machineId(own.dataFolder)]
    expect(await takenOver({ dataFolder: everybody }, own.program)).toEqual(own)
    expect(readConfig(everybody)).toEqual(settings)
    expect(machineId(everybody)).toBe(id)
    expect(launchctl()).toMatch(new RegExp(`^bootout gui/${process.getuid?.()}/`))
  })

  test('changes nothing when the computer is connected already, or another program is the one that installs', async () => {
    const { own, everybody } = installed()
    expect(await takenOver({ dataFolder: everybody }, '/Applications/File Server.app/Contents/MacOS/file-server')).toBeNull()
    expect(existsSync(everybody)).toBe(false)
    writeConfig(everybody, { ...readConfig(own.dataFolder), connection: connection('Huber Architekten') })
    expect(await takenOver({ dataFolder: everybody }, own.program)).toBeNull()
    expect(readConfig(everybody).connection?.organizationName).toBe('Huber Architekten')
  })
})

test('a value is one word to the shell, whatever it holds', () => {
  expect(['/usr/local/lib/file-server', 'a b', "it's"].map(quotedForShell)).toEqual(['/usr/local/lib/file-server', "'a b'", `'it'\\''s'`])
})
