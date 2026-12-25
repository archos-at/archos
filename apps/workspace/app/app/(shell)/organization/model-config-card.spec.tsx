import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { ModelConfigCard } from './model-config-card'

const GROUP = {
  id: 'answers',
  label: 'Answers',
  description: 'Writes the answer',
  requirements: { requiredParameters: [], minContextLength: 0 },
}

function stubOffice(): void {
  const office = { zdrOnly: false }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/organization/model-config/zdr') {
        office.zdrOnly = (JSON.parse(String(init?.body)) as { enabled: boolean }).enabled
        return Response.json({})
      }
      if (url.startsWith('/api/organization/model-config/models')) {
        return Response.json({
          models: [{ id: 'vendor/chosen', name: 'Chosen', contextLength: 8192, creditsPerRequest: null, zdrSafe: true }],
        })
      }
      return Response.json({
        agentGroups: [GROUP],
        defaults: { answers: 'vendor/default' },
        catalogSource: null,
        zdrOnly: office.zdrOnly,
        activeVersion: null,
      })
    })
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('ModelConfigCard', () => {
  test('keeps a model chosen but not saved yet when the zero-retention switch is turned', async () => {
    stubOffice()
    const user = userEvent.setup()
    render(<ModelConfigCard />)

    await user.click(await screen.findByRole('button', { name: 'Change' }))
    await user.click(await screen.findByRole('option', { name: /vendor\/chosen/ }))
    expect(screen.getByRole('button', { name: 'Save as new version' })).toBeInTheDocument()
    await user.click(screen.getByRole('switch'))

    await waitFor(() => expect(screen.getByRole('switch')).toBeChecked())
    expect(screen.getByText('vendor/chosen')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save as new version' })).toBeInTheDocument()
  })
})
