/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { ALL_PERMISSION_SPECS } from './catalog'
import released from './released-permissions.json'
import { RETIRED_PERMISSIONS } from './retired-permissions'

describe('released permissions', () => {
  const declared: string[] = ALL_PERMISSION_SPECS.map((permission) => permission.slug)

  it('are each still declared or retired: WorkOS keeps one the catalog drops, and the deploy stops on it', () => {
    const kept = new Set([...declared, ...RETIRED_PERMISSIONS.map((permission) => permission.slug)])
    expect(
      released.filter((slug) => !kept.has(slug)),
      'add these to RETIRED_PERMISSIONS in the change that removes them; keep them in released-permissions.json'
    ).toEqual([])
  })

  it('list every declared permission, so its removal is noticed', () => {
    expect(
      declared.filter((slug) => !released.includes(slug)),
      'add these to released-permissions.json'
    ).toEqual([])
  })
})
