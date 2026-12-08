import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import type { Job } from '@/adapters/api/jobs-client'
import { ScheduleTimetable } from './schedule-timetable'

const job = (overrides: Partial<Job> = {}): Job => ({
  id: 'j1',
  projectId: 'p1',
  name: 'Täglicher Brandschutz-Scan',
  prompt: 'Prüfe die Brandschutzpunkte.',
  skillName: null,
  output: 'chat',
  dataSources: null,
  grounding: null,
  pinnedAt: null,
  templateId: null,
  enabled: true,
  scheduleCron: '0 6 * * *',
  scheduleTimezone: 'Europe/Vienna',
  dueAt: null,
  nextRunAt: null,
  lastRunAt: null,
  createdBy: 'u',
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
  ...overrides,
})

async function blocks(): Promise<HTMLElement[]> {
  await waitFor(() => expect(screen.getAllByTestId('timetable-block').length).toBeGreaterThan(0))
  return screen.getAllByTestId('timetable-block')
}

describe('what the grid shows', () => {
  test('a daily schedule lands on every one of the seven days', async () => {
    render(<ScheduleTimetable schedules={[job()]} />)
    expect(await blocks()).toHaveLength(7)
  })

  test('two schedules at the same minute render as two blocks, side by side', async () => {
    render(
      <ScheduleTimetable
        schedules={[
          job({ id: 'a', name: 'Scan A', scheduleCron: '0 6 * * 1' }),
          job({ id: 'b', name: 'Scan B', scheduleCron: '0 6 * * 1' }),
        ]}
      />,
    )
    const found = await blocks()
    expect(found).toHaveLength(2)
    const widths = found.map((block) => block.style.width)
    expect(new Set(widths).size).toBe(1)
    expect(new Set(found.map((block) => block.style.left)).size).toBe(2)
  })

  test('a cron nobody can parse is NAMED, never silently left off', async () => {
    render(<ScheduleTimetable schedules={[job({ id: 'broken', name: 'Kaputt', scheduleCron: 'nope' })]} />)
    await waitFor(() =>
      expect(screen.getByText(/Not shown on the grid/i)).toHaveTextContent('Kaputt'),
    )
  })
})

describe('navigating and cropping', () => {
  test('a week with no schedules says so rather than drawing an empty grid', async () => {
    render(<ScheduleTimetable schedules={[]} />)
    await waitFor(() => expect(screen.getByText(/Nothing scheduled yet/i)).toBeInTheDocument())
    expect(screen.queryByTestId('timetable-grid')).not.toBeInTheDocument()
  })

  test('stepping to another week re-expands, and offers the way back to today', async () => {
    const user = userEvent.setup()
    render(<ScheduleTimetable schedules={[job()]} />)
    await blocks()
    await user.click(screen.getByRole('button', { name: /Next week/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Today$/ })).toBeInTheDocument())
    expect(await blocks()).toHaveLength(7)
  })
})
