/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import contract from '../../../../contracts/cad-release.json'
import connector from '../../../../contracts/cad-connector.json'
import type { CadRelease } from './release'
import { newerArrival } from './release-offer'
import { NO_RULES, type CadReleaseRules } from './release-rules'
import { inRollout, nextVersionFor, officeLets, updateAnswer, updatePath } from './update-offer'
import {
  CAD_MACHINE_UPDATES,
  CAD_OUTCOMES_A_SYNC,
  CAD_UPDATE_OUTCOMES,
  CAD_UPDATE_PARTS,
  CAD_UPDATE_REASON,
  cadOfficeUpdatesSchema,
  choiceFor,
  triesFirst,
  versionRun,
  type CadOfficeUpdates,
} from './update-wire'

const { manifest, envelope } = contract.example
const RELEASE: CadRelease = {
  envelope,
  manifest: manifest as CadRelease['manifest'],
  files: manifest.artifacts.map((one) => ({ ...one, address: `https://downloads.example.test/${one.file}` })) as CadRelease['files'],
}
const PUBLISHED = new Date(manifest.publishedAt)
const days = (count: number) => new Date(PUBLISHED.getTime() + count * 24 * 60 * 60 * 1000)
const COMPUTER = { id: '6f1c1b4e-35c4-4f0f-9a39-1f8d1e1b2c3d', platform: 'windows', version: '0.1.0.140' }
const AT_ONCE: CadOfficeUpdates = { mode: 'automatic' }
const ask = (over: Partial<Parameters<typeof updateAnswer>[0]> = {}) =>
  updateAnswer({ release: RELEASE, rules: NO_RULES, choice: AT_ONCE, computer: COMPUTER, accepts: ['update'], now: days(0), ...over })

describe('what the sync answers a computer about updates', () => {
  it('hands the signed release and the files for the computer’s system to a connector that accepts it', () => {
    expect(ask()).toEqual({
      release: envelope,
      connector: 'https://downloads.example.test/cad-connector-windows-0.1.0.148.zip',
      installer: 'https://downloads.example.test/Workspace-in-Archicad-0.1.0.148.exe',
      withdrawn: [],
    })
  })

  it('says nothing to a connector that does not accept it', () => {
    expect(ask({ accepts: ['show.bringsIntoView'] })).toBeNull()
  })

  it.each([
    ['runs that version already', { ...COMPUTER, version: '0.1.0.148' }],
    ['runs a later one', { ...COMPUTER, version: '0.1.0.150' }],
    ['runs a system the release has no file for', { ...COMPUTER, platform: 'linux' }],
  ])('offers nothing to a computer that %s', (_case, computer) => {
    expect(ask({ computer })).toBeNull()
  })

  it('never offers a version the platform took back, and tells every computer of it', () => {
    const rules: CadReleaseRules = { shares: {}, withdrawn: ['0.1.0.148', '0.1.0.145'] }
    expect(ask({ rules })).toEqual({ release: null, connector: null, installer: null, withdrawn: ['0.1.0.148', '0.1.0.145'] })
    expect(ask({ rules, accepts: [] })).toBeNull()
  })

  it('tells of a version taken back even to a computer that runs the newest', () => {
    const rules: CadReleaseRules = { shares: {}, withdrawn: ['0.1.0.145'] }
    expect(ask({ rules, computer: { ...COMPUTER, version: '0.1.0.148' } })?.withdrawn).toEqual(['0.1.0.145'])
  })

  it('waits as long as the office said, and offers it after', () => {
    const choice: CadOfficeUpdates = { mode: 'delayed', delayDays: 7 }
    expect(ask({ choice, now: days(6.9) })).toBeNull()
    expect(ask({ choice, now: days(7) })?.release).toEqual(envelope)
  })

  it('offers only what the office said yes to, when it says so', () => {
    expect(ask({ choice: { mode: 'manual', approvedVersion: null } })).toBeNull()
    expect(ask({ choice: { mode: 'manual', approvedVersion: '0.1.0.147' } })).toBeNull()
    expect(ask({ choice: { mode: 'manual', approvedVersion: '0.1.0.148' } })?.release).toEqual(envelope)
  })
})

describe('a rollout to a share of computers', () => {
  const computers = Array.from({ length: 2000 }, (_, index) => `computer-${index}`)

  it('reaches every computer without a share, none with 0 and all with 100', () => {
    expect(computers.every((id) => inRollout(id, '0.1.0.148', undefined))).toBe(true)
    expect(computers.some((id) => inRollout(id, '0.1.0.148', 0))).toBe(false)
    expect(computers.every((id) => inRollout(id, '0.1.0.148', 100))).toBe(true)
  })

  it('reaches about the share it says, the same computers every time, and more of them as the share grows', () => {
    const reached = (share: number) => computers.filter((id) => inRollout(id, '0.1.0.148', share))
    expect(reached(20).length).toBeGreaterThan(330)
    expect(reached(20).length).toBeLessThan(470)
    expect(reached(20)).toEqual(reached(20))
    expect(reached(20).every((id) => reached(50).includes(id))).toBe(true)
  })

  it('holds a version back from a computer outside its share', () => {
    const outside = computers.find((id) => !inRollout(id, '0.1.0.148', 10)) ?? ''
    const rules: CadReleaseRules = { shares: { '0.1.0.148': 10 }, withdrawn: [] }
    expect(nextVersionFor(RELEASE, rules, { ...COMPUTER, id: outside })).toBeNull()
    expect(nextVersionFor(RELEASE, NO_RULES, { ...COMPUTER, id: outside })).toBe('0.1.0.148')
  })
})

describe('how a computer comes to a newer version', () => {
  it.each([
    ['takes it by itself where the office and its IT let it', AT_ONCE, ['update'], 'automatic', 'itself'],
    ['takes it by itself some days after', { mode: 'delayed', delayDays: 3 }, ['update'], 'automatic', 'itself'],
    ['is told of where the office has not said yes yet', { mode: 'manual', approvedVersion: null }, ['update'], 'automatic', 'tell'],
    ['takes it by itself once the office said yes', { mode: 'manual', approvedVersion: '0.1.0.148' }, ['update'], 'automatic', 'itself'],
    ['is told of where its IT says a person installs it', AT_ONCE, ['update'], 'notify', 'tell'],
    ['is told of where its connector is too old to update itself', AT_ONCE, [], null, 'tell'],
    ['is not told of where its IT switched updates off', AT_ONCE, ['update'], 'off', 'silent'],
  ] as const)('%s', (_case, choice, accepts, machine, path) => {
    expect(updatePath(choice, '0.1.0.148', accepts, machine)).toBe(path)
  })

  it('lets a version through the office by its choice', () => {
    expect(officeLets(AT_ONCE, '0.1.0.148', manifest.publishedAt, days(0))).toBe(true)
    expect(officeLets({ mode: 'manual', approvedVersion: '0.1.0.149' }, '0.1.0.148', manifest.publishedAt, days(0))).toBe(true)
  })
})

describe('what a computer runs', () => {
  it('is the older of its connector and the add-on its installer brought', () => {
    expect(versionRun('0.1.0.148', '0.1.0.140')).toBe('0.1.0.140')
    expect(versionRun('0.1.0.140', '0.1.0.148')).toBe('0.1.0.140')
    expect(versionRun('0.1.0.148', null)).toBe('0.1.0.148')
    expect(versionRun('0.1.0.148', 'unknown')).toBe('0.1.0.148')
  })

  it('keeps the release coming to a computer whose connector took it, until its installer brought it too', () => {
    const tookItItself = { ...COMPUTER, version: '0.1.0.148' }
    expect(ask({ computer: tookItItself })).toBeNull()
    expect(ask({ computer: { ...tookItItself, version: versionRun('0.1.0.148', '0.1.0.140') } })?.installer).toBe(
      'https://downloads.example.test/Workspace-in-Archicad-0.1.0.148.exe'
    )
    expect(ask({ computer: { ...tookItItself, version: versionRun('0.1.0.148', '0.1.0.148') } })).toBeNull()
  })
})

describe('the update words of the connector contract', () => {
  it('are the ones the workspace reads', () => {
    const { updates } = connector
    expect([...CAD_UPDATE_PARTS]).toEqual(updates.parts)
    expect([...CAD_UPDATE_OUTCOMES]).toEqual(updates.outcomes)
    expect([...CAD_MACHINE_UPDATES]).toEqual(updates.machineUpdates)
    expect(CAD_OUTCOMES_A_SYNC).toBe(updates.mostPerSync)
    expect(CAD_UPDATE_REASON.source).toBe(updates.reasonPattern)
    expect(updates.connectorReasons.every((reason) => CAD_UPDATE_REASON.test(reason))).toBe(true)
  })
})

describe('what the office’s list says of a newer version', () => {
  const said = (choice: CadOfficeUpdates, over: { release?: CadRelease | null; updatesBy?: 'automatic' | 'notify' | 'off' | null; now?: Date } = {}) =>
    newerArrival(over.release === undefined ? RELEASE : over.release, choice, '0.1.0.148', over.updatesBy === undefined ? 'automatic' : over.updatesBy, over.now ?? days(0))

  it('comes by itself only where nothing holds it back', () => {
    expect(said(AT_ONCE)).toEqual({ by: 'itself' })
    expect(said({ mode: 'manual', approvedVersion: '0.1.0.148' })).toEqual({ by: 'itself' })
    expect(said({ mode: 'delayed', delayDays: 7 }, { now: days(7) })).toEqual({ by: 'itself' })
  })

  it('waits for the office’s yes or for its days, and names the day', () => {
    expect(said({ mode: 'manual', approvedVersion: null })).toEqual({ by: 'office' })
    expect(said({ mode: 'delayed', delayDays: 7 }, { now: days(6) })).toEqual({ by: 'later', from: days(7).toISOString() })
  })

  it('is the IT’s to install where it set so, where the computer says nothing and where no release is signed', () => {
    for (const over of [{ updatesBy: 'notify' as const }, { updatesBy: null }, { release: null }]) expect(said(AT_ONCE, over)).toEqual({ by: 'installer' })
  })

  it('promises no installation where the IT switched updates off', () => {
    for (const release of [RELEASE, null]) expect(said(AT_ONCE, { release, updatesBy: 'off' })).toEqual({ by: 'off' })
  })
})

describe('a computer the office tries new versions on first', () => {
  const TRIED = '6f1c1e9e-4b8f-4b39-9a39-0d1f6f0f2a11'
  const OTHER = '0b7f8d0e-7a0c-4a51-8f3e-3c2b4c6d9e22'

  it('takes a version as soon as it is out, while the others wait for the days or the yes', () => {
    const choices: CadOfficeUpdates[] = [{ mode: 'delayed', delayDays: 7, first: [TRIED] }, { mode: 'manual', approvedVersion: null, first: [TRIED] }]
    for (const choice of choices) {
      const at = (id: string) => newerArrival(RELEASE, choiceFor(choice, id), '0.1.0.148', 'automatic', days(0))
      expect(at(TRIED)).toEqual({ by: 'itself' })
      expect(at(OTHER)).not.toEqual({ by: 'itself' })
      expect(updateAnswer({ release: RELEASE, rules: NO_RULES, choice: choiceFor(choice, TRIED), computer: { id: TRIED, platform: 'windows', version: '0.1.0.147' }, accepts: ['update'], now: days(0) })?.release).toEqual(envelope)
      expect(triesFirst(choice, TRIED)).toBe(true)
      expect(triesFirst(choice, OTHER)).toBe(false)
    }
  })

  it('is none while every computer takes a version at once', () => {
    expect(triesFirst(AT_ONCE, TRIED)).toBe(false)
    expect(choiceFor(AT_ONCE, TRIED)).toBe(AT_ONCE)
  })

  it('is named by the id the office computers list gives, at most ten of them', () => {
    expect(cadOfficeUpdatesSchema.safeParse({ mode: 'delayed', delayDays: 7, first: ['Bert'] }).success).toBe(false)
    expect(cadOfficeUpdatesSchema.safeParse({ mode: 'delayed', delayDays: 7, first: Array.from({ length: 11 }, () => TRIED) }).success).toBe(false)
    expect(cadOfficeUpdatesSchema.parse({ mode: 'manual', approvedVersion: null })).toEqual({ mode: 'manual', approvedVersion: null })
  })
})
