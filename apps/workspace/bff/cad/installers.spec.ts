import { describe, expect, it } from 'vitest'
import { installerAddress, listInstallers } from './installers'
import { currentOffer, versionStanding } from './release-offer'

const env = (over: Record<string, string>): NodeJS.ProcessEnv => over as unknown as NodeJS.ProcessEnv
const WINDOWS = 'https://files.example.test/1.2.0/unsigned/setup-1.2.0.exe'
const SUM = '0a'.repeat(32)
const standing = async (platform: string, has: string | null, offered: NodeJS.ProcessEnv) =>
  versionStanding(await currentOffer(offered), { id: 'dev_1', platform }, has)

describe('the installers on offer', () => {
  it('lists what the deployment has, and whether the system will warn', async () => {
    expect(await listInstallers(env({ CAD_INSTALLER_WINDOWS_URL: `${WINDOWS}#sha256=${SUM.toUpperCase()}`, CAD_INSTALLER_MACOS_URL: 'https://files.example.test/a.pkg' }))).toEqual([
      { system: 'windows', signed: false, fileName: 'setup-1.2.0.exe', address: WINDOWS, version: '1.2.0', sha256: SUM },
      { system: 'macos', signed: true, fileName: 'a.pkg', address: 'https://files.example.test/a.pkg', version: null, sha256: null },
    ])
  })

  it.each(['sha256=abc', `md5=${SUM}`, `sha256=${SUM}0`, 'top'])('passes no checksum on for #%s, and hands out the file all the same', async (hash) => {
    const offered = env({ CAD_INSTALLER_WINDOWS_URL: `${WINDOWS}#${hash}` })
    expect((await listInstallers(offered))[0]).toMatchObject({ address: WINDOWS, sha256: null })
    expect(await installerAddress('windows', offered)).toBe(WINDOWS)
  })

  it.each(['', 'http://files.example.test/a.exe', 'nonsense'])('offers nothing for the address %j', async (address) => {
    expect(await listInstallers(env({ CAD_INSTALLER_WINDOWS_URL: address }))).toEqual([])
  })

  it.each([['windows', '1.1.9', '1.2.0'], ['windows', '1.2.0', null], ['windows', '1.10.0', null], ['windows', null, null], ['macos', '1.0.0', null]])(
    'tells a computer (%s, %s) of the newer version %s',
    async (platform, has, newer) => expect((await standing(platform, has, env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS }))).newerVersion).toBe(newer)
  )

  it('reads the version of the build from the name of its file, not from a folder above it', async () => {
    const address = 'https://files.example.test/1.2.0/unsigned/ARCHOS-in-Archicad-1.2.0.57.exe'
    expect((await listInstallers(env({ CAD_INSTALLER_WINDOWS_URL: address })))[0]).toMatchObject({ version: '1.2.0.57' })
  })

  it.each([
    ['an older build of the same release', '1.2.0.56', '1.2.0.57', false, null],
    ['a build before the builds had numbers', '1.2.0', '1.2.0.57', false, null],
    ['a build with a number of fewer digits', '1.2.0.9', '1.2.0.57', false, null],
    ['the very build on offer', '1.2.0.57', null, true, null],
    ['a later build than is on offer', '1.2.0.100', null, true, '1.2.0.57'],
    ['a version that is no version', 'from source', null, false, null],
  ])('tells a computer that runs %s (%s) of the newer build %s', async (_case, has, newer, newest, previewAfter) => {
    const offered = env({ CAD_INSTALLER_WINDOWS_URL: 'https://files.example.test/ARCHOS-in-Archicad-1.2.0.57.exe' })
    expect(await standing('windows', has, offered)).toEqual({ newerVersion: newer, knownNewest: newest, previewAfter })
  })

  it('knows no other system', async () => {
    expect(await installerAddress('windows', env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS }))).toBe(WINDOWS)
    await expect(installerAddress('macos', env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS }))).rejects.toThrow('no installer')
    await expect(installerAddress('constructor', env({}))).rejects.toThrow('no installer')
  })
})
