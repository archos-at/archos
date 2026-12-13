/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { homeOf } from './home'

const nowhere = { projectId: null, conversationId: null, ownerUserId: null }

describe('the home a file is kept in', () => {
  it('is the project, the chat, the person or the office the document belongs to', () => {
    expect(homeOf({ ...nowhere, scope: 'project', projectId: 'p-1' })).toBe('project.p-1')
    expect(homeOf({ ...nowhere, scope: 'session', conversationId: 'c-1' })).toBe('chat.c-1')
    expect(homeOf({ ...nowhere, scope: 'personal', ownerUserId: 'user_01' })).toBe('personal.user_01')
    expect(homeOf({ ...nowhere, scope: 'office_shelf' })).toBe('office')
  })

  it('keeps to the characters and the length the file service accepts in a name', () => {
    const home = homeOf({ ...nowhere, scope: 'session', conversationId: `a/b c${'x'.repeat(300)}` })

    expect(home).toMatch(/^chat\.a_b_cx+$/)
    expect(home).toHaveLength(200)
  })

  it('refuses a document that does not say where it belongs', () => {
    expect(() => homeOf({ ...nowhere, scope: 'project' })).toThrow('a project file needs the id of its project')
  })
})
