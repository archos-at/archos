import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { I18nProvider } from '@/i18n'

import { toast } from 'sonner'
import { BudgetUsageCard } from './budget-usage-card'

interface ModelFixture {
  model: string
  day: { amount: number; events: number }
  month: { amount: number; events: number }
}

const usageBody = (
  perModel: ModelFixture[],
  orgBudget: { dailyLimit: number | null; monthlyLimit: number | null } = {
    dailyLimit: null,
    monthlyLimit: null,
  },
  unit: 'credit' | 'token' = 'credit'
): unknown => ({
  unit,
  summary: {
    day: {
      amount: perModel.reduce((sum, m) => sum + m.day.amount, 0),
      events: perModel.reduce((sum, m) => sum + m.day.events, 0),
    },
    month: {
      amount: perModel.reduce((sum, m) => sum + m.month.amount, 0),
      events: perModel.reduce((sum, m) => sum + m.month.events, 0),
    },
    perModel,
  },
  perMember: null,
  orgBudget: { ...orgBudget, explicit: true },
  status: { blocked: false },
})

const model = (name: string, dayAmount: number, monthAmount: number): ModelFixture => ({
  model: name,
  day: { amount: dayAmount, events: Math.round(dayAmount) },
  month: { amount: monthAmount, events: Math.round(monthAmount) },
})

function stubFetch(usage: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const body = url.includes('/usage')
        ? usage
        : { organization: { dailyLimit: null, monthlyLimit: null }, policies: [] }
      return { ok: true, status: 200, json: async () => body } as unknown as Response
    })
  )
}

const rowNames = (): string[] =>
  within(screen.getByTestId('spend-table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getByTestId('spend-series-name').textContent ?? '')

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BudgetUsageCard — spend visualization', () => {
  test('assigns colour by model id and order by spend, so a rank change never repaints', async () => {
    stubFetch(
      usageBody([
        model('alpha-model', 1, 30),
        model('mid-model', 0, 10),
        model('zeta-model', 5, 60),
      ])
    )
    render(<BudgetUsageCard isAdmin={false} />)

    const bar = await screen.findByTestId('spend-composition')
    expect(rowNames()).toEqual(['Zeta Model', 'Alpha Model', 'Mid Model'])
    const fills = Array.from(bar.children).map((el) => (el as HTMLElement).style.backgroundColor)
    expect(fills).toEqual([
      'var(--spend-series-1)', // alpha-model
      'var(--spend-series-2)', // mid-model
      'var(--spend-series-3)', // zeta-model — third alphabetically, biggest spender
    ])
  })

  test('folds the ninth model into a neutral Other, pinned last', async () => {
    const many = Array.from({ length: 10 }, (_, i) =>
      model(`model-${String(i).padStart(2, '0')}`, 0, i >= 8 ? 500 : 10)
    )
    stubFetch(usageBody(many))
    render(<BudgetUsageCard isAdmin={false} />)

    const bar = await screen.findByTestId('spend-composition')
    const fills = Array.from(bar.children).map((el) => (el as HTMLElement).style.backgroundColor)
    expect(fills).toHaveLength(9)
    expect(fills.filter((fill) => fill === 'var(--spend-other)')).toEqual(['var(--spend-other)'])
    expect(fills.at(-1)).toBe('var(--spend-other)')
    expect(rowNames().at(-1)).toContain('Other models')
  })

  test('names each model as people say it, as the AI settings do, its id in the tooltip', async () => {
    stubFetch(usageBody([model('openai/gpt-5.5', 1, 30), model('anthropic/claude-opus-5.5:thinking', 5, 60)]))
    render(<BudgetUsageCard isAdmin={false} />)

    await screen.findByTestId('spend-table')
    expect(rowNames()).toEqual(['Claude Opus 5.5', 'GPT 5.5'])
    const names = within(screen.getByTestId('spend-table')).getAllByTestId('spend-series-name')
    expect(names.map((name) => name.getAttribute('title'))).toEqual(['anthropic/claude-opus-5.5:thinking', 'openai/gpt-5.5'])
    expect(within(screen.getByTestId('spend-table')).queryByText('openai/gpt-5.5')).toBeNull()
  })

  test('prints every value as text, so nothing is reachable only by hovering', async () => {
    stubFetch(usageBody([model('alpha-model', 1, 30), model('zeta-model', 5, 60)]))
    render(<BudgetUsageCard isAdmin={false} />)

    await screen.findByTestId('spend-table')
    const table = screen.getByTestId('spend-table')
    expect(within(table).getByText('60 credits')).toBeDefined()
    expect(within(table).getByText('30 credits')).toBeDefined()
    expect(within(table).getByText('5 credits')).toBeDefined()
    expect(within(table).getByText('1 credits')).toBeDefined()
    expect(within(table).getByText('60 requests')).toBeDefined()
  })

  test('the meter carries state: within the limit, then over it with the limit marked', async () => {
    stubFetch(usageBody([model('alpha-model', 2, 120)], { dailyLimit: 10, monthlyLimit: 100 }))
    render(<BudgetUsageCard isAdmin={false} />)

    await waitFor(() => expect(screen.getAllByTestId(/^budget-meter-/)).toHaveLength(2))
    const [today, month] = screen.getAllByTestId(/^budget-meter-/)
    expect(today.dataset.testid).toBe('budget-meter-within')
    expect(month.dataset.testid).toBe('budget-meter-over')

    expect((today.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'var(--spend-meter)'
    )
    expect((month.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'var(--spend-meter-over)'
    )
    expect(within(month).getByTestId('budget-limit-tick')).toBeDefined()
    expect(within(today).queryByTestId('budget-limit-tick')).toBeNull()
    expect(screen.getByText('120 credits of 100 credits')).toBeDefined()
  })

  test('an organization on its own key sees tokens, a note, and never the word credits', async () => {
    stubFetch(
      usageBody(
        [model('alpha-model', 812, 48200)],
        { dailyLimit: null, monthlyLimit: 100000 },
        'token'
      )
    )
    render(<BudgetUsageCard isAdmin={false} />)

    await screen.findByTestId('spend-table')
    expect(screen.getByTestId('budget-own-key-note')).toBeDefined()
    expect(screen.getByText('48.2K tokens of 100K tokens')).toBeDefined()
    expect(within(screen.getByTestId('spend-table')).getByText('812 tokens')).toBeDefined()
    expect(screen.queryByText(/\d\s?credits/i)).toBeNull()
  })

  test('says so in words when nothing was spent, rather than drawing an empty bar', async () => {
    stubFetch(usageBody([]))
    render(<BudgetUsageCard isAdmin={false} />)

    expect(await screen.findByText('No usage recorded in this period.')).toBeDefined()
    expect(screen.queryByTestId('spend-composition')).toBeNull()
    expect(screen.queryByTestId('spend-table')).toBeNull()
  })

  test('an unreadable organization limit blocks Save instead of saving no limit', async () => {
    const calls: { url: string; method: string; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string | undefined })
        const body = url.includes('/usage')
          ? usageBody([model('openai/gpt-5', 1, 10)], { dailyLimit: 50, monthlyLimit: null })
          : url.includes('/budgets')
            ? { organization: { dailyLimit: 50, monthlyLimit: null }, policies: [] }
            : url.includes('/members')
              ? { members: [] }
              : { projects: [] }
        return { ok: true, status: 200, json: async () => body } as unknown as Response
      })
    )
    render(<BudgetUsageCard isAdmin />)

    const daily = await screen.findByLabelText(/Daily limit/i)
    await userEvent.clear(daily)
    await userEvent.type(daily, '-5')

    expect(daily).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText(/leave blank for no limit/i)).toBeInTheDocument()
    for (const input of [daily, screen.getByLabelText(/Monthly limit/i)]) expect(input.closest('[data-slot="field"]')).toHaveClass('sm:grid-rows-subgrid')
    const save = screen.getByRole('button', { name: /Save limits/i })
    expect(save).toBeDisabled()
    expect(calls.some((call) => call.method === 'PUT')).toBe(false)

    await userEvent.clear(daily)
    expect(daily).not.toHaveAttribute('aria-invalid')
    expect(save).not.toBeDisabled()
  })

  test.each([
    [false, 'shared by the whole office.'],
    [true, 'set specifically for your office'],
  ])('explains the ingest allowance by where it came from (set by an operator: %s)', async (explicit, copy) => {
    stubFetch({
      ...(usageBody([model('alpha-model', 1, 30)], { dailyLimit: 10, monthlyLimit: 100 }) as object),
      ingest: { month: { amount: 40, events: 3 }, monthlyLimit: explicit ? 5000 : 300, explicit },
    })
    render(<BudgetUsageCard isAdmin={false} />)

    const ingest = await screen.findByTestId('ingest-usage')
    expect(ingest).toHaveTextContent(copy)
    expect(ingest).not.toHaveTextContent(explicit ? 'shared by the whole office.' : 'set specifically')
  })
})

describe('BudgetUsageCard — setting limits', () => {
  interface Call {
    url: string
    method: string
    body: unknown
  }

  function stubOffice(stored: { dailyLimit: number | null; monthlyLimit: number | null }): Call[] {
    const calls: Call[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
        if (url === '/api/organization/usage') return Response.json(usageBody([]))
        if (url === '/api/organization/budgets') {
          return Response.json({
            organization: stored,
            policies: [],
            projects: [{ id: 'p1', name: 'Wohnbau Graz' }],
          })
        }
        if (url === '/api/organization/members') {
          return Response.json({ members: [{ id: 'user_1', email: 'anna@example.com', name: 'Anna Weber' }] })
        }
        return new Response(null, { status: 403 })
      })
    )
    return calls
  }

  test('shows a German reader the stored amounts the way they are typed, and saves them as typed', async () => {
    const calls = stubOffice({ dailyLimit: 12.125, monthlyLimit: 1.5 })
    render(
      <I18nProvider initialLocale="de">
        <BudgetUsageCard isAdmin />
      </I18nProvider>
    )

    expect(await screen.findByLabelText(/Tageslimit/)).toHaveValue('12,125')
    expect(screen.getByLabelText(/Monatslimit/)).toHaveValue('1,5')
    const save = screen.getByRole('button', { name: 'Limits speichern' })
    await userEvent.type(screen.getByLabelText(/Tageslimit/), '5')
    await userEvent.click(save)

    await waitFor(() => expect(calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
      dailyLimit: 12.1255,
      monthlyLimit: 1.5,
    }))
  })

  test('keeps an organization limit being typed when a member limit is saved beside it', async () => {
    stubOffice({ dailyLimit: 50, monthlyLimit: null })
    render(<BudgetUsageCard isAdmin />)

    const daily = await screen.findByLabelText(/Daily limit/i)
    await userEvent.clear(daily)
    await userEvent.type(daily, '75')
    await userEvent.click(await screen.findByRole('button', { name: /anna@example\.com/ }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText(/Monthly limit/i), '20')
    await userEvent.click(within(dialog).getByRole('button', { name: /Save/i }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByLabelText(/Daily limit/i)).toHaveValue('75')
  })

  test('offers every project the budgets answer names, whether the reader may open it or not', async () => {
    stubOffice({ dailyLimit: null, monthlyLimit: null })
    render(<BudgetUsageCard isAdmin />)

    await userEvent.click(await screen.findByRole('combobox'))

    expect(await screen.findByRole('option', { name: 'Wohnbau Graz' })).toBeInTheDocument()
  })
})

describe('BudgetUsageCard — the office limits', () => {
  const stubLimits = () => {
    let stored: { dailyLimit: number | null; monthlyLimit: number | null } = { dailyLimit: 1000, monthlyLimit: 10000 }
    const writes: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (init?.method === 'PUT') {
          const body = JSON.parse(String(init.body)) as typeof stored
          writes.push(body)
          stored = { dailyLimit: body.dailyLimit, monthlyLimit: body.monthlyLimit }
          return Response.json({})
        }
        if (url.includes('/members')) return Response.json({ members: [] })
        return Response.json(url.includes('/usage') ? usageBody([]) : { organization: stored, policies: [] })
      })
    )
    return writes
  }

  test('offers to save only a change, saves it on Enter and says it is saved', async () => {
    const writes = stubLimits()
    const user = userEvent.setup()
    render(<BudgetUsageCard isAdmin />)
    const daily = await screen.findByLabelText(/Daily limit/)
    await waitFor(() => expect(daily).toHaveValue('1000'))
    const save = screen.getByRole('button', { name: /Save limits/ })
    expect(save).toBeDisabled()
    expect(save).toHaveClass('h-10')

    await user.type(daily, '{Enter}')
    expect(writes).toEqual([])

    await user.clear(daily)
    await user.type(daily, '7{Enter}')

    await waitFor(() => expect(save).toHaveAttribute('data-state', 'saved'))
    expect(writes).toEqual([{ scope: 'organization', dailyLimit: 7, monthlyLimit: 10000 }])

    await user.type(daily, '0')
    expect(save).toHaveAttribute('data-state', 'idle')
    expect(save).toBeEnabled()
  })
})

describe('BudgetUsageCard — one failure, one announcement', () => {
  const failing = (down: (url: string) => boolean): void => {
    const usage = usageBody([model('alpha-model', 1, 30)])
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (down(url)) return { ok: false, status: 500, json: async () => ({}) } as unknown as Response
      const body = url.includes('/usage') ? usage : url.includes('/members') ? { members: [] } : { organization: { dailyLimit: null, monthlyLimit: null }, policies: [] }
      return { ok: true, status: 200, json: async () => body } as unknown as Response
    }))
  }

  test('says a failed first load in the card alone, without a message on top', async () => {
    const said = vi.spyOn(toast, 'error')
    failing(() => true)
    render(<BudgetUsageCard isAdmin />)

    await screen.findByTestId('load-error-retry')
    expect(said).not.toHaveBeenCalled()
    said.mockRestore()
  })

  test('says it when only the members’ names are missing from a card that stands', async () => {
    const said = vi.spyOn(toast, 'error')
    failing((url) => url.includes('/members'))
    render(<BudgetUsageCard isAdmin />)

    await waitFor(() => expect(said).toHaveBeenCalledWith('The members’ names could not be loaded. Please reload the page.'))
    expect(screen.queryByTestId('load-error-retry')).toBeNull()
    said.mockRestore()
  })
})
