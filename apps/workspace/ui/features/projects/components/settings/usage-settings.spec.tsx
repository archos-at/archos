import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import type { ProjectUsage } from '@/lib/budgets/project-usage'
import { UsageSettings } from './usage-settings'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const usage = (overrides: Partial<ProjectUsage> = {}): ProjectUsage => ({
  unit: 'credit',
  day: { amount: 10, events: 4 },
  month: { amount: 120, events: 40 },
  perModel: [{ model: 'anthropic/claude-sonnet-5.5', month: { amount: 120, events: 40 } }],
  projectLimit: null,
  orgLimit: { unit: 'credit', dailyLimit: 100, monthlyLimit: 1000 },
  blockedScope: null,
  ...overrides,
})

describe('UsageSettings', () => {
  test('without a project limit, says only the organization’s applies', () => {
    render(<UsageSettings projectId="p1" usage={usage()} canEditLimit />)

    expect(screen.getByTestId('project-limit')).toHaveTextContent(
      'No project limit. Only the organization’s limit applies.'
    )
    expect(screen.getByRole('button', { name: 'Set limit' })).toBeInTheDocument()
  })

  test('names each model as people say it, its id in the tooltip', () => {
    render(<UsageSettings projectId="p1" usage={usage()} canEditLimit />)

    expect(screen.getByText('Claude Sonnet 5.5')).toHaveAttribute('title', 'anthropic/claude-sonnet-5.5')
    expect(screen.queryByText('anthropic/claude-sonnet-5.5')).toBeNull()
  })

  test('meters against the tighter of the project and organization limits', () => {
    render(
      <UsageSettings
        projectId="p1"
        usage={usage({ projectLimit: { unit: 'credit', dailyLimit: 5, monthlyLimit: null } })}
        canEditLimit
      />
    )

    expect(screen.getAllByTestId('budget-meter-over')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Change limit' })).toBeInTheDocument()
  })

  test('says which limit has stopped the project', () => {
    render(<UsageSettings projectId="p1" usage={usage({ blockedScope: 'project' })} canEditLimit />)

    expect(
      screen.getByText('This project’s limit is exhausted. New requests here are blocked.')
    ).toBeInTheDocument()
  })

  test('offers no editor to a reader who may not set the limit', () => {
    render(<UsageSettings projectId="p1" usage={usage()} canEditLimit={false} />)

    expect(screen.queryByRole('button', { name: 'Set limit' })).not.toBeInTheDocument()
  })
})
