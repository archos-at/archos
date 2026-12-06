/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { switchProjectHref } from './project-switch-target'

const to = (pathname: string, search = ''): string => switchProjectHref(pathname, search, 'b')

describe('switchProjectHref', () => {
  it('keeps the section the person is in', () => {
    expect(to('/app/projects/a/files')).toBe('/app/projects/b/files')
    expect(to('/app/projects/a/knowledge')).toBe('/app/projects/b/knowledge')
    expect(to('/app/projects/a/settings')).toBe('/app/projects/b/settings')
    expect(to('/app/projects/a/settings/memory')).toBe('/app/projects/b/settings/memory')
    expect(to('/app/projects/a/files/open-points')).toBe('/app/projects/b/files/open-points')
  })

  it('stays in chat, without the conversation of the project left', () => {
    expect(to('/app/projects/a/chat', '?session=c-1')).toBe('/app/projects/b/chat')
  })

  it('drops what belongs to the project left: an item, a folder', () => {
    expect(to('/app/projects/a/files/mail/m-1')).toBe('/app/projects/b/files/mail')
    expect(to('/app/projects/a/files', '?folder=f-1')).toBe('/app/projects/b/files')
  })

  it('keeps the view of a section', () => {
    expect(to('/app/projects/a/automation', '?tab=tasks&view=list&skill=s')).toBe(
      '/app/projects/b/automation?tab=tasks&view=list'
    )
  })

  it('lands on settings where a page needs a right the other project may not grant', () => {
    expect(to('/app/projects/a/settings/members')).toBe('/app/projects/b/settings')
    expect(to('/app/projects/a/settings/usage')).toBe('/app/projects/b/settings')
  })

  it('opens chat from a page of one project’s own lifecycle, or from outside a project', () => {
    expect(to('/app/projects/a/intake')).toBe('/app/projects/b/chat')
    expect(to('/app/projects/a/setup')).toBe('/app/projects/b/chat')
    expect(to('/app/projects')).toBe('/app/projects/b/chat')
    expect(to('/app/office-shelf')).toBe('/app/projects/b/chat')
  })
})
