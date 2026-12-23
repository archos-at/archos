/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import {
  backReaches,
  previousVisit,
  recordVisit,
  type ReturnTrail,
} from './return-trail'

const visits = (...paths: string[]): ReturnTrail => paths.map((path) => ({ path }))

describe('recordVisit', () => {
  test('appends each new location in visit order', () => {
    let trail = recordVisit([], '/app/projects')
    trail = recordVisit(trail, '/app/projects/p1/files')
    trail = recordVisit(trail, '/app/office-shelf')
    expect(trail).toEqual(visits('/app/projects', '/app/projects/p1/files', '/app/office-shelf'))
  })

  test('collapses a repeat of the current location (a replace is not a step)', () => {
    const trail = recordVisit(visits('/app/office-shelf'), '/app/office-shelf')
    expect(trail).toEqual(visits('/app/office-shelf'))
  })

  test('unwinds to an earlier location instead of stacking a second copy', () => {
    const trail = recordVisit(
      visits('/app/projects', '/app/projects/p1/files', '/app/office-shelf'),
      '/app/projects/p1/files'
    )
    expect(trail).toEqual(visits('/app/projects', '/app/projects/p1/files'))
  })

  test('collapses sibling pages inside a tabbed settings shell into one step', () => {
    let trail = recordVisit(visits('/app/projects/p1/chat'), '/app/platform')
    trail = recordVisit(trail, '/app/platform/models')
    trail = recordVisit(trail, '/app/platform/knowledge')
    expect(trail).toEqual(visits('/app/projects/p1/chat', '/app/platform/knowledge'))
  })

  test('does not collapse a project section into the previous project page', () => {
    const trail = recordVisit(visits('/app/projects/p1/files'), '/app/projects/p1/chat')
    expect(trail).toEqual(visits('/app/projects/p1/files', '/app/projects/p1/chat'))
  })
})

describe('previousVisit', () => {
  test('returns the location one step back', () => {
    expect(previousVisit(visits('/app/projects/p1/files', '/app/office-shelf'), '/app/office-shelf')).toEqual({
      path: '/app/projects/p1/files',
    })
  })

  test('returns null for the first location of the session', () => {
    expect(previousVisit(visits('/app/office-shelf'), '/app/office-shelf')).toBeNull()
  })

  test('returns null with no trail at all (new tab, direct link)', () => {
    expect(previousVisit([], '/app/office-shelf')).toBeNull()
  })

  test('refuses to answer for a page that is not the top of the stack', () => {
    expect(
      previousVisit(visits('/app/projects', '/app/office-shelf', '/app/inbox'), '/app/office-shelf')
    ).toBeNull()
  })

  test('skips sibling settings tabs and names the project the reader left', () => {
    expect(
      previousVisit(
        visits('/app/projects/p1/chat', '/app/organization', '/app/organization/models'),
        '/app/organization/models',
      ),
    ).toEqual({ path: '/app/projects/p1/chat' })
  })

  test('leads from a page opened on the profile back to the profile', () => {
    const trail = recordVisit(recordVisit(visits('/app/projects/p1/chat'), '/app/profile'), '/app/profile/connectors')
    expect(previousVisit(trail, '/app/profile/connectors')).toEqual({ path: '/app/profile' })
  })
})

describe('backReaches', () => {
  const FILES = '/app/projects/p1/files'

  test('is true when the page one step back is the target', () => {
    expect(backReaches(visits('/app/projects/p1/files/open-points', FILES), FILES, '/app/projects/p1/files/open-points')).toBe(true)
    expect(backReaches(visits('/app/projects', '/app/inbox', FILES), FILES, '/app/inbox')).toBe(true)
  })

  test('is false for a target that is not one step back', () => {
    expect(backReaches(visits('/app/inbox', '/app/projects/p2/chat', FILES), FILES, '/app/inbox')).toBe(false)
  })

  test('is false with no record of how the reader got here (a new tab, a shared link)', () => {
    expect(backReaches([], FILES, '/app/inbox')).toBe(false)
    expect(backReaches(visits(FILES), FILES, '/app/inbox')).toBe(false)
  })

  test('is false when naming the target skipped a settings tab, which puts it two entries back', () => {
    const models = '/app/organization/models'
    expect(backReaches(visits('/app/projects/p1/chat', '/app/organization', models), models, '/app/projects/p1/chat')).toBe(false)
  })
})
