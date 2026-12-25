/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import contract from '../../../../contracts/cad-release.json'
import connector from '../../../../contracts/cad-connector.json'
import type { CadRelease } from './release'
import { NO_RULES, type CadReleaseRules } from './release-rules'
import { inRollout, nextVersionFor, updateAnswer, updatePath } from './update-offer'
import { CAD_MACHINE_UPDATES, CAD_OUTCOMES_A_SYNC, CAD_UPDATE_OUTCOMES, CAD_UPDATE_PARTS, CAD_UPDATE_REASON, choiceFor, versionRun, type CadOfficeUpdates } from './update-wire'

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
  it('hands the signed release and the files for the computer’s system to a connector that accepts it, and nothing to one that does not', () => {
    expect(ask()).toEqual({
      release: envelope,
      connector: 'https://downloads.example.test/cad-connector-windows-0.1.0.148.zip',
      installer: 'https://downloads.example.test/Workspace-in-Archicad-0.1.0.148.exe',
      withdrawn: [],
    })
    expect(ask({ accepts: ['show.bringsIntoView'] })).toBeNull()
    expect(ask({ computer: { ...COMPUTER, version: '0.1.0.148' } })).toBeNull()
  })

  it('never offers a version the platform took back, and tells every computer of it', () => {
    const rules: CadReleaseRules = { shares: {}, withdrawn: ['0.1.0.148', '0.1.0.145'] }
    expect(ask({ rules })).toEqual({ release: null, connector: null, installer: null, withdrawn: ['0.1.0.148', '0.1.0.145'] })
    expect(ask({ rules: { shares: {}, withdrawn: ['0.1.0.145'] }, computer: { ...COMPUTER, version: '0.1.0.148' } })?.withdrawn).toEqual(['0.1.0.145'])
  })

  it('waits as long as the office said, and offers only what it said yes to', () => {
    const delayed: CadOfficeUpdates = { mode: 'delayed', delayDays: 7 }
    expect(ask({ choice: delayed, now: days(6.9) })).toBeNull()
    expect(ask({ choice: delayed, now: days(7) })?.release).toEqual(envelope)
    expect(ask({ choice: { mode: 'manual', approvedVersion: '0.1.0.147' } })).toBeNull()
    expect(ask({ choice: { mode: 'manual', approvedVersion: '0.1.0.148' } })?.release).toEqual(envelope)
  })

  it('gives a computer the office tries versions on first a version at once, while the others wait', () => {
    const TRIED = '6f1c1e9e-4b8f-4b39-9a39-0d1f6f0f2a11'
    const choice: CadOfficeUpdates = { mode: 'manual', approvedVersion: null, first: [TRIED] }
    expect(ask({ choice: choiceFor(choice, TRIED), computer: { ...COMPUTER, id: TRIED } })?.release).toEqual(envelope)
    expect(ask({ choice: choiceFor(choice, COMPUTER.id) })).toBeNull()
  })

  it('keeps the release coming to a computer whose connector took it, until its installer brought the add-on too', () => {
    expect(versionRun('0.1.0.148', '0.1.0.140')).toBe('0.1.0.140')
    expect(ask({ computer: { ...COMPUTER, version: versionRun('0.1.0.148', '0.1.0.140') } })?.installer).toBe('https://downloads.example.test/Workspace-in-Archicad-0.1.0.148.exe')
    expect(ask({ computer: { ...COMPUTER, version: versionRun('0.1.0.148', '0.1.0.148') } })).toBeNull()
  })
})

describe('a rollout to a share of computers', () => {
  const computers = Array.from({ length: 2000 }, (_, index) => `computer-${index}`)
  const reached = (share: number) => computers.filter((id) => inRollout(id, '0.1.0.148', share))

  it('reaches about the share it says, the same computers every time, and more of them as the share grows', () => {
    expect(reached(20).length).toBeGreaterThan(330)
    expect(reached(20).length).toBeLessThan(470)
    expect(reached(20).every((id) => reached(50).includes(id))).toBe(true)
  })

  it('holds a version back from a computer outside its share', () => {
    const outside = computers.find((id) => !inRollout(id, '0.1.0.148', 10)) ?? ''
    expect(nextVersionFor(RELEASE, { shares: { '0.1.0.148': 10 }, withdrawn: [] }, { ...COMPUTER, id: outside })).toBeNull()
    expect(nextVersionFor(RELEASE, NO_RULES, { ...COMPUTER, id: outside })).toBe('0.1.0.148')
  })
})

it('comes to a newer version by itself only where the office and its IT let it, and never where its IT switched updates off', () => {
  expect(updatePath(AT_ONCE, '0.1.0.148', ['update'], 'automatic')).toBe('itself')
  expect(updatePath({ mode: 'manual', approvedVersion: null }, '0.1.0.148', ['update'], 'automatic')).toBe('tell')
  expect(updatePath(AT_ONCE, '0.1.0.148', ['update'], 'notify')).toBe('tell')
  expect(updatePath(AT_ONCE, '0.1.0.148', ['update'], 'off')).toBe('silent')
})

it('reads the update words of the connector contract', () => {
  const { updates } = connector
  expect([...CAD_UPDATE_PARTS]).toEqual(updates.parts)
  expect([...CAD_UPDATE_OUTCOMES]).toEqual(updates.outcomes)
  expect([...CAD_MACHINE_UPDATES]).toEqual(updates.machineUpdates)
  expect(CAD_OUTCOMES_A_SYNC).toBe(updates.mostPerSync)
  expect(CAD_UPDATE_REASON.source).toBe(updates.reasonPattern)
})
