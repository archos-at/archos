import { describe, expect, it } from 'vitest'
import { installerAddress, listInstallers, versionStanding } from './installers'

const env = (over: Record<string, string>): NodeJS.ProcessEnv => over as unknown as NodeJS.ProcessEnv
const WINDOWS = 'https://files.example.test/1.2.0/unsigned/setup-1.2.0.exe'

describe('the installers on offer', () => {
  it('lists what the deployment has, and whether the system will warn', () => {
    expect(listInstallers(env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS, CAD_INSTALLER_MACOS_URL: 'https://files.example.test/a.pkg' }))).toEqual([
      { system: 'windows', signed: false, fileName: 'setup-1.2.0.exe', address: WINDOWS, version: '1.2.0' },
      { system: 'macos', signed: true, fileName: 'a.pkg', address: 'https://files.example.test/a.pkg', version: null },
    ])
  })

  it.each(['', 'http://files.example.test/a.exe', 'nonsense'])('offers nothing for the address %j', (address) => {
    expect(listInstallers(env({ CAD_INSTALLER_WINDOWS_URL: address }))).toEqual([])
  })

  it.each([['windows', '1.1.9', '1.2.0'], ['windows', '1.2.0', null], ['windows', '1.10.0', null], ['windows', null, null], ['macos', '1.0.0', null]])(
    'tells a computer (%s, %s) of the newer version %s',
    (platform, has, newer) => expect(versionStanding(platform, has, env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS })).newerVersion).toBe(newer)
  )

  it('knows no other system', () => {
    expect(installerAddress('windows', env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS }))).toBe(WINDOWS)
    expect(() => installerAddress('macos', env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS }))).toThrow('no installer')
    expect(() => installerAddress('constructor', env({}))).toThrow('no installer')
  })
})
