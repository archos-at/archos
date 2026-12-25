import { describe, expect, it } from 'vitest'
import { listInstallers } from './installers'
import { currentOffer, versionStanding } from './release-offer'

const env = (over: Record<string, string>): NodeJS.ProcessEnv => over as unknown as NodeJS.ProcessEnv
const WINDOWS = 'https://files.example.test/1.2.0/unsigned/setup-1.2.0.57.exe'
const SUM = '0a'.repeat(32)

describe('the installers on offer', () => {
  it('names the file, its version, its checksum and whether the system will warn, and offers nothing over plain http', async () => {
    const offered = env({ CAD_INSTALLER_WINDOWS_URL: `${WINDOWS}#sha256=${SUM.toUpperCase()}`, CAD_INSTALLER_MACOS_URL: 'https://files.example.test/a.pkg' })
    expect(await listInstallers(offered)).toEqual([
      { system: 'windows', signed: false, fileName: 'setup-1.2.0.57.exe', address: WINDOWS, version: '1.2.0.57', sha256: SUM },
      { system: 'macos', signed: true, fileName: 'a.pkg', address: 'https://files.example.test/a.pkg', version: null, sha256: null },
    ])
    expect(await listInstallers(env({ CAD_INSTALLER_WINDOWS_URL: 'http://files.example.test/a.exe' }))).toEqual([])
  })

  it('passes no checksum on that is not a whole sha256', async () => {
    expect((await listInstallers(env({ CAD_INSTALLER_WINDOWS_URL: `${WINDOWS}#md5=${SUM}` })))[0]).toMatchObject({ address: WINDOWS, sha256: null })
  })

  it('tells a computer of a newer build, and of none when it runs that build or a later one', async () => {
    const standing = async (has: string) => versionStanding(await currentOffer(env({ CAD_INSTALLER_WINDOWS_URL: WINDOWS })), { id: 'dev_1', platform: 'windows' }, has)
    expect((await standing('1.2.0.56')).newerVersion).toBe('1.2.0.57')
    expect((await standing('1.2.0.57')).newerVersion).toBeNull()
    expect((await standing('1.2.0.100')).newerVersion).toBeNull()
  })
})
