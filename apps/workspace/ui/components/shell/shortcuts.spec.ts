/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'

import { railSections } from './project-sections'
import {
  jumpTargets,
  modifierLabel,
  resolveJump,
  shortcutSections,
  LEADER_KEY,
  type ShortcutFlags,
} from './shortcuts'

const ALL: ShortcutFlags = {
  canViewOrganization: true,
  showKnowledge: true,
  canAccessOfficeShelf: true,
  canCollaborate: true,
  canAccessInbox: true,
}

const MINIMAL: ShortcutFlags = { canViewOrganization: false }

describe('jumpTargets', () => {
  test('every leader key is unique under every flag combination', () => {
    const flagKeys = Object.keys(ALL) as (keyof ShortcutFlags)[]
    for (let mask = 0; mask < 1 << flagKeys.length; mask++) {
      const flags: ShortcutFlags = {}
      flagKeys.forEach((key, index) => {
        flags[key] = Boolean(mask & (1 << index))
      })
      const keys = jumpTargets(flags).map((target) => target.key)
      expect(new Set(keys).size, `duplicate under ${JSON.stringify(flags)}`).toBe(keys.length)
    }
  })

  test('leader keys are single lowercase letters, and never the leader itself', () => {
    for (const target of jumpTargets(ALL)) {
      expect(target.key).toMatch(/^[a-z]$/)
      expect(target.key).not.toBe(LEADER_KEY)
    }
  })

  test('flag-gated destinations appear only with their flag', () => {
    const minimal = jumpTargets(MINIMAL).map((target) => target.key)
    expect(minimal).toContain('p') // the projects list is always reachable
    expect(minimal).not.toContain('o') // organization
    expect(minimal).not.toContain('a') // archiv
    expect(minimal).not.toContain('i') // inbox
    expect(minimal).not.toContain('k') // knowledge

    const all = jumpTargets(ALL).map((target) => target.key)
    for (const key of ['o', 'a', 'i', 'k']) expect(all).toContain(key)
  })

  test('the inbox jump follows canAccessInbox, not canCollaborate (ADR-0042)', () => {
    const withoutCollaboration = jumpTargets({ canAccessInbox: true, canCollaborate: false })
    expect(withoutCollaboration.map((target) => target.key)).toContain('i')
    expect(resolveJump('i', { canAccessInbox: true, canCollaborate: false }, null)).toBe('/app/inbox')

    expect(jumpTargets({ canCollaborate: true }).map((target) => target.key)).not.toContain('i')
    expect(resolveJump('i', { canCollaborate: true }, null)).toBeNull()
  })

  test('every rail section a user can see has a jump', () => {
    const jumps = new Set(jumpTargets(ALL).map((target) => target.key))
    for (const section of railSections(ALL)) {
      expect(section.shortcutKey, `rail section "${section.key}" has no jump key`).toBeTruthy()
      expect(jumps).toContain(section.shortcutKey)
    }
  })
})

describe('resolveJump', () => {
  test('project sections resolve to null without a project', () => {
    expect(resolveJump('f', ALL, null)).toBeNull()
    expect(resolveJump('c', ALL, null)).toBeNull()
  })

  test('unbound and gated-off keys resolve to null', () => {
    expect(resolveJump('z', ALL, 'p1')).toBeNull()
    expect(resolveJump('a', MINIMAL, 'p1')).toBeNull()
  })

  test('the second key is matched case-insensitively', () => {
    expect(resolveJump('F', ALL, 'p1')).toBe('/app/projects/p1/files')
  })
})

describe('shortcutSections', () => {
  test('the navigation group mirrors the jump targets exactly', () => {
    const navigation = shortcutSections(ALL).find((section) => section.id === 'navigation')
    expect(navigation?.rows.map((row) => row.id)).toEqual(
      jumpTargets(ALL).map((target) => `jump-${target.key}`),
    )
  })

  test('row ids are unique across the whole sheet', () => {
    const ids = shortcutSections(ALL).flatMap((section) => section.rows.map((row) => row.id))
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('modifierLabel', () => {
  test.each(['MacIntel', 'iPhone', 'iPad', 'macOS'])('%s reads as ⌘', (platform) => {
    expect(modifierLabel(platform)).toBe('⌘')
  })

  test.each(['Win32', 'Windows', 'Linux x86_64', '', undefined, null])(
    '%s reads as Ctrl',
    (platform) => {
      expect(modifierLabel(platform)).toBe('Ctrl')
    },
  )
})
