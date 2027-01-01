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

describe('setting up an office', () => {
  test('the office is created under the name and country of the form', async () => {
    render(<Setup />)
    const name = screen.getByRole('textbox', { name: 'Organization name' })
    await userEvent.type(name, 'Atelier Nord')
    await userEvent.click(screen.getByRole('combobox'))
    await userEvent.click(screen.getByRole('option', { name: 'Austria' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create organization' }))
    expect(await screen.findByRole('heading', { name: 'Atelier Nord' })).toBeInTheDocument()
  })

  test('what stands in for the form takes its place', () => {
    render(
      <OrganizationSetup email={null} selfServeDisabled={false} createdName={null} error={null} onCreate={async () => {}} onSignOut={() => {}}>
        An invitation waits
      </OrganizationSetup>
    )
    expect(screen.getByText('An invitation waits')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
