import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import { OrganizationSetup } from './organization-setup'

function Setup({ invited = false }: { invited?: boolean }) {
  const [created, setCreated] = useState<string | null>(null)
  return (
    <OrganizationSetup
      email="anna@example.at"
      selfServeDisabled={invited}
      createdName={created}
      error={null}
      onCreate={async ({ name }) => setCreated(name)}
      onSignOut={() => {}}
    />
  )
}

const stage = () => screen.getAllByTestId('house-drawing').at(-1)?.getAttribute('data-stage')

describe('setting up an office', () => {
  test('the house goes up with what the form is told, and its title block names the office', async () => {
    render(<Setup />)
    expect(stage()).toBe('plot')
    const name = screen.getByRole('textbox', { name: 'Organization name' })
    await userEvent.type(name, 'Atelier Nord')
    expect(stage()).toBe('groundFloor')
    expect(screen.getByTestId('setup-drawing')).toHaveTextContent('Atelier Nord')
    await userEvent.clear(name)
    expect(stage()).toBe('plot')
    await userEvent.type(name, 'Atelier Nord')
    await userEvent.click(screen.getByRole('combobox'))
    await userEvent.click(screen.getByRole('option', { name: 'Austria' }))
    expect(stage()).toBe('upperFloor')
    expect(screen.getByTestId('setup-drawing')).toHaveTextContent('Austria')
    await userEvent.click(screen.getByRole('button', { name: 'Create organization' }))
    expect(await screen.findByRole('heading', { name: 'Atelier Nord' })).toBeInTheDocument()
    expect(stage()).toBe('finished')
  })

  test('nobody is shown an office of their own where new ones are not made', () => {
    render(<Setup invited />)
    expect(screen.queryByTestId('house-drawing')).toBeNull()
  })
})
