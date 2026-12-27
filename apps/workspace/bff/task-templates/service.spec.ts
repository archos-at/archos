/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => { throw new Error('no database in this test') }) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn().mockResolvedValue(new Map()) }))
vi.mock('@/lib/tasks/repository', () => ({ findDefinition: vi.fn(async () => ({ projectId: 'p1', plan: {} })) }))
vi.mock('@/lib/tasks/subject-access', async () => {
  const { NotFoundError } = await import('@/lib/api/errors')
  return { requireMaySeeSubject: vi.fn(async () => { throw new NotFoundError('Task not found.') }) }
})

const { deleteTaskTemplate, editTaskTemplate, mayEditTemplate, saveTaskAsTemplate } = await import('./service')

const member = { userId: 'user-a', role: 'member', permissions: [] as string[] }

describe('who may change an office template', () => {
  it('lets whoever saved it change it', () => {
    expect(mayEditTemplate(member, 'user-a')).toBe(true)
  })

  it('lets someone who manages the office’s skills change anyone’s', () => {
    expect(mayEditTemplate({ ...member, permissions: ['org:skills:manage'] }, 'user-b')).toBe(true)
  })

  it('keeps every other member to using it', () => {
    expect(mayEditTemplate(member, 'user-b')).toBe(false)
  })
})

describe('a built-in template is not the office’s to change', () => {
  const session = { ...member, organizationId: 'org-1' } as unknown as AuthorizedSession

  it('answers not found to an edit', async () => {
    await expect(editTaskTemplate(session, 'p1', 'builtin:compare-files', { name: 'x' })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('answers not found to a delete', async () => {
    await expect(deleteTaskTemplate(session, 'p1', 'builtin:compare-files')).rejects.toMatchObject({ status: 404 })
  })
})

describe('saving a task as a template', () => {
  it('copies nothing from a task about a document the person may no longer read', async () => {
    const session = { ...member, organizationId: 'org-1' } as unknown as AuthorizedSession

    await expect(saveTaskAsTemplate(session, 'p1', 't1', {})).rejects.toMatchObject({ status: 404 })
  })
})
