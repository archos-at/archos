import { describe, expect, it } from 'vitest'
import type { Translator } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { checksumCommand, removalCommand, rolloutText, silentCommand } from './office-rollout'

const WINDOWS: CadInstaller = { system: 'windows', signed: true, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null, sha256: null }
const MAC: CadInstaller = { system: 'macos', signed: false, fileName: 'setup.pkg', address: 'https://files.example.test/setup.pkg', version: null, sha256: 'b'.repeat(64) }
const keyAndValues: Translator = (key, values) => `${key} ${JSON.stringify(values ?? {})}`
const networkLine = (origin: string): string => rolloutText([WINDOWS], origin, keyAndValues).split('\n').find((line) => line.includes('text.network')) ?? ''

describe('rolloutText', () => {
  it('names the protocol and port the connector really dials, so a plain address is not called HTTPS', () => {
    expect(networkLine('https://office.example')).toContain('"port":"443","protocol":"HTTPS"')
    expect(networkLine('http://office.example')).toContain('"port":"80","protocol":"HTTP"')
    expect(networkLine('http://localhost:3000')).toContain('"port":"3000","protocol":"HTTP"')
  })

  it('sets every command and every checksum apart by a blank line, so a long one that wraps cannot run into the next', () => {
    const origin = 'https://office.example'
    const sums = ['a'.repeat(64), 'b'.repeat(64)] as const
    const installers = [{ ...WINDOWS, sha256: sums[0] }, { ...MAC, sha256: sums[1] }]
    const lines = rolloutText(installers, origin, keyAndValues).split('\n')
    const apart = [...sums, ...installers.flatMap((one) => [checksumCommand(one), silentCommand(one, origin), removalCommand(one.system)])]
    for (const value of apart) {
      const at = lines.findIndex((line) => line.trim() === value)
      expect(at, value).toBeGreaterThan(0)
      expect([lines[at - 1], lines[at + 1]], value).toEqual(['', ''])
    }
  })

  it('leaves what the office decides about copying to the office, out of the text for the IT', () => {
    expect(rolloutText([WINDOWS], 'https://office.example', keyAndValues)).not.toMatch(/copies|copy/i)
  })
})
