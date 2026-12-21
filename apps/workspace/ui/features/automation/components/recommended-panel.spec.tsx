import { act, render, screen, within } from '@/test-utils'
import { beforeEach, expect, test, vi } from 'vitest'
import { BUILTIN_TEMPLATES } from '@/lib/task-templates/catalog'

const listTaskTemplates = vi.fn()
vi.mock('@/adapters/api/jobs-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/adapters/api/jobs-client')>()),
  listTaskTemplates: (...args: unknown[]) => listTaskTemplates(...args),
}))

const { RecommendedPanel } = await import('./recommended-panel')

beforeEach(() => {
  listTaskTemplates.mockReset()
  listTaskTemplates.mockResolvedValue(BUILTIN_TEMPLATES)
})

async function renderPanel() {
  render(<RecommendedPanel projectId="p1" canManageJobs />)
  await act(async () => {
    await Promise.resolve()
  })
}

test('the cards take columns from the width of their section, not of the window, so a narrow pane keeps one per row', async () => {
  await renderPanel()
  const columns = screen.getAllByTestId('template-card')[0].parentElement as HTMLElement
  expect(columns.className).not.toMatch(/(^|\s)(sm|md|lg|xl|2xl):grid-cols-/)
  expect(columns.className).toMatch(/(^|\s)@[\w-]+\/templates:grid-cols-2/)
  expect(columns.closest('.\\@container\\/templates')).not.toBeNull()
})

test('a template title wraps whole, beside its category, and is never cut off', async () => {
  await renderPanel()
  for (const card of screen.getAllByTestId('template-card')) {
    const title = within(card).getByRole('heading', { level: 3 })
    expect(title.className).not.toMatch(/\btruncate\b|\bline-clamp|\bwhitespace-nowrap\b/)
    expect(title.parentElement?.className).toMatch(/\bflex-wrap\b/)
  }
})
