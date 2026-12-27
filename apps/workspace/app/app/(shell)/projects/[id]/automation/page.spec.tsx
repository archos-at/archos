import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const may = vi.hoisted(() => vi.fn())
const session = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'u-1' }))
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NEXT_NOT_FOUND') },
  redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`) },
}))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (page: (of: typeof session) => unknown) => page(session) }))
vi.mock('@/lib/authz/decide', () => ({ can: may }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ id: 'p1' })) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isAutomationEnabled: () => true, isSkillsEnabled: () => true }))
vi.mock('@/i18n/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/features/tasks/components/tasks-panel', () => ({
  TasksPanel: ({ canManageJobs }: { canManageJobs: boolean }) => <div data-testid="panel">{String(canManageJobs)}</div>,
}))
vi.mock('@/features/automation/components/recommended-panel', () => ({
  RecommendedPanel: ({ canManageJobs }: { canManageJobs: boolean }) => <div data-testid="panel">{String(canManageJobs)}</div>,
}))

import { automationHrefs } from '@/features/tasks/lib/automation-hrefs'
import AutomationPage from './page'
import RecommendedPage from './recommended/page'

const params = Promise.resolve({ id: 'p1' })
const pages = [
  ['automation', () => AutomationPage({ params, searchParams: Promise.resolve({}) })],
  ['recommended', () => RecommendedPage({ params })],
] as const

beforeEach(() => {
  may.mockReset()
})

describe.each(pages)('the %s page', (_name, page) => {
  test.each([true, false])('hands on whether the person may manage the jobs: %s', async (allowed) => {
    may.mockResolvedValue(allowed)
    render(await page())

    expect(screen.getByTestId('panel')).toHaveTextContent(String(allowed))
    expect(may).toHaveBeenCalledWith(session, 'project:skills:manage', { type: 'project', id: 'p1' })
  })

  test('does not pass a failed check off as a refusal', async () => {
    may.mockRejectedValue(new Error('database unreachable'))
    await expect(page()).rejects.toThrow('database unreachable')
  })
})

test('an old link to a template goes on to its set-up in Recommended', async () => {
  const page = AutomationPage({ params, searchParams: Promise.resolve({ template: 'weekly-digest' }) })
  await expect(page).rejects.toThrow(`NEXT_REDIRECT ${automationHrefs('p1').setUp('weekly-digest')}`)
})
