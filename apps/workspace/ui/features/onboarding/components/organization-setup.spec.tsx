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

const sheet = () => screen.getAllByTestId('setup-drawing').at(-1)

describe('setting up an office', () => {
  test('the title block of the sheet says what the form is told', async () => {
    render(<Setup />)
    const name = screen.getByRole('textbox', { name: 'Organization name' })
    await userEvent.type(name, 'Atelier Nord')
    expect(sheet()).toHaveTextContent('Atelier Nord')
    await userEvent.click(screen.getByRole('combobox'))
    await userEvent.click(screen.getByRole('option', { name: 'Austria' }))
    expect(sheet()).toHaveTextContent('Austria')
    await userEvent.click(screen.getByRole('button', { name: 'Create organization' }))
    expect(await screen.findByRole('heading', { name: 'Atelier Nord' })).toBeInTheDocument()
  })

  test('what stands in for the form is shown without a sheet to fill in', () => {
    render(
      <OrganizationSetup email={null} selfServeDisabled={false} createdName={null} error={null} onCreate={async () => {}} onSignOut={() => {}}>
        An invitation waits
      </OrganizationSetup>
    )
    expect(screen.getByText('An invitation waits')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByTestId('setup-drawing')).toBeNull()
  })

  test('nobody is shown an office of their own where new ones are not made', () => {
    render(<Setup invited />)
    expect(screen.queryByTestId('setup-drawing')).toBeNull()
  })
})
