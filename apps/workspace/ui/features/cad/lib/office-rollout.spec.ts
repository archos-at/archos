import { describe, expect, it } from 'vitest'
import type { Translator } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { rolloutText } from './office-rollout'

const WINDOWS: CadInstaller = { system: 'windows', signed: true, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null, sha256: null }
const keyAndValues: Translator = (key, values) => `${key} ${JSON.stringify(values ?? {})}`
const networkLine = (origin: string): string => rolloutText([WINDOWS], origin, keyAndValues).split('\n').find((line) => line.includes('text.network')) ?? ''

describe('rolloutText', () => {
  it('names the protocol and port the connector really dials, so a plain address is not called HTTPS', () => {
    expect(networkLine('https://office.example')).toContain('"port":"443","protocol":"HTTPS"')
    expect(networkLine('http://office.example')).toContain('"port":"80","protocol":"HTTP"')
    expect(networkLine('http://localhost:3000')).toContain('"port":"3000","protocol":"HTTP"')
  })

  it('leaves what the office decides about copying to the office, out of the text for the IT', () => {
    expect(rolloutText([WINDOWS], 'https://office.example', keyAndValues)).not.toMatch(/copies|copy/i)
  })
})
