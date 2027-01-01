import { describe, expect, it, vi } from 'vitest'
import { render } from '@/test-utils'
import { RecommendedPanel } from './recommended-panel'

const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/app/projects/p1/automation/recommended',
  useSearchParams: () => new URLSearchParams('template=gone'),
}))
vi.mock('@/adapters/api/jobs-client', () => ({ listTaskTemplates: vi.fn(async () => []) }))
vi.mock('@/features/tasks', () => ({
  AutomationPlaces: () => null,
  automationHrefs: () => ({ recommended: '/app/projects/p1/automation/recommended', setUp: () => '', task: () => '' }),
}))
vi.mock('./template-cards', () => ({ TemplateCards: () => null }))

describe('a link to a template that is not there', () => {
  it('says so and takes the name out of the address', async () => {
    window.history.replaceState(null, '', '/app/projects/p1/automation/recommended?template=gone')
    render(<RecommendedPanel projectId="p1" canManageJobs />)

    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.any(String), { id: 'template-gone' }))
    expect(window.location.search).toBe('')
  })
})
