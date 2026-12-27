/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'

import { isSectionPathActive, railSections } from './project-sections'
import type { RailSide } from './rail-side'
import { PERSONAL_SIDE } from './shell-side'
import {
  jumpTargets,
  modifierLabel,
  PERSONAL_JUMP_KEY,
  resolveJump,
  type ShortcutFlags,
} from './shortcuts'

const ALL: ShortcutFlags = {
  showKnowledge: true,
  canAccessOfficeShelf: true,
  canCollaborate: true,
  canAccessInbox: true,
}

const MINIMAL: ShortcutFlags = {}

const IN_PROJECT: RailSide = { mode: 'project', projectId: 'p1' }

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

  test('flag-gated destinations appear only with their flag', () => {
    const minimal = jumpTargets(MINIMAL).map((target) => target.key)
    expect(minimal).toContain('p') // the projects list is always reachable
    expect(minimal).toContain('o') // organization, everybody's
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
  test('the open points keep their key without a line in the side bar', () => {
    expect(railSections(ALL).map(({ key }) => key)).not.toContain('openPoints')
    expect(resolveJump('l', ALL, { mode: 'project', projectId: 'p1' })).toBe('/app/projects/p1/open-points')
  })

  test('the open points belong to the files: their line stays marked there', () => {
    const marked = railSections(ALL).filter((section) => isSectionPathActive(section, '/app/projects/p1', '/app/projects/p1/open-points'))
    expect(marked.map(({ key }) => key)).toEqual(['files'])
  })

  test('project sections resolve to null without a project', () => {
    expect(resolveJump('f', ALL, null)).toBeNull()
    expect(resolveJump('c', ALL, null)).toBeNull()
  })

  test('on the personal side the same keys lead to the chats and files of the person', () => {
    expect(resolveJump('c', ALL, PERSONAL_SIDE)).toBe('/app/personal/chat?new=1')
    expect(resolveJump('f', ALL, PERSONAL_SIDE)).toBe('/app/personal-shelf')
    expect(resolveJump('s', ALL, PERSONAL_SIDE)).toBeNull()
  })

  test('one key leads to the personal side from anywhere', () => {
    expect(resolveJump(PERSONAL_JUMP_KEY, ALL, IN_PROJECT)).toBe('/app/personal/chat')
    expect(resolveJump(PERSONAL_JUMP_KEY, MINIMAL, null)).toBe('/app/personal/chat')
  })

  test('unbound and gated-off keys resolve to null', () => {
    expect(resolveJump('z', ALL, IN_PROJECT)).toBeNull()
    expect(resolveJump('a', MINIMAL, IN_PROJECT)).toBeNull()
  })

  test('the second key is matched case-insensitively', () => {
    expect(resolveJump('F', ALL, IN_PROJECT)).toBe('/app/projects/p1/files')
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

describe('inside the CAD program', () => {
  test('the keys lead to a new chat, another project and the search, and nowhere else', () => {
    const flags = { showAutomation: true, showKnowledge: true, canAccessInbox: true, canAccessOfficeShelf: true, canAccessOfficeStandards: true, insideProgram: true }
    expect(jumpTargets(flags).map((target) => target.key).sort()).toEqual(['c', 'p', 'u'])
    expect(resolveJump('f', flags, { mode: 'project', projectId: 'p1' })).toBeNull()
  })
})
