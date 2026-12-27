import { fireEvent, render, screen } from '@/test-utils'
import { expect, test, vi } from 'vitest'
import { FIXTURE_TEMPLATES } from '@/app/dev/_fixtures/automation'
import { RecommendedPanel } from './recommended-panel'

const push = vi.fn()
const template = FIXTURE_TEMPLATES[0]

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/app/projects/p1/automation/recommended',
  useSearchParams: () => new URLSearchParams({ template: template.id }),
}))

vi.mock('@/adapters/api/jobs-client', () => ({ listTaskTemplates: async () => FIXTURE_TEMPLATES }))

vi.mock('@/features/jobs/schedule-wizard', () => ({
  ScheduleWizard: ({ draft, onSaved }: { draft: { name: string }; onSaved: (task: { id: string }) => void }) => (
    <button type="button" onClick={() => onSaved({ id: 'job-saved' })}>
      Save {draft.name}
    </button>
  ),
}))

test('a saved setup opens the new task’s own page', async () => {
  render(<RecommendedPanel projectId="p1" canManageJobs />)
  fireEvent.click(await screen.findByRole('button', { name: `Save ${template.name}` }))
  expect(push).toHaveBeenCalledWith('/app/projects/p1/automation?schedule=job-saved')
})

test('a reader who may not manage tasks sees the templates, not the form', async () => {
  render(<RecommendedPanel projectId="p1" canManageJobs={false} />)
  expect((await screen.findAllByTestId('template-card')).length).toBe(FIXTURE_TEMPLATES.length)
  expect(screen.queryByTestId('template-setup')).not.toBeInTheDocument()
})
