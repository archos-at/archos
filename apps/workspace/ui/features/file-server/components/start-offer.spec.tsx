import { beforeEach, describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { StartOffer } from './start-offer'

beforeEach(() => window.localStorage.clear())

describe('the office’s server on the start page', () => {
  it.each([
    [{ step: 'connect' } as const, 'Connect server'],
    [{ step: 'link', serverId: 'server-1', serverName: 'SRV-BUERO' } as const, 'Assign folders'],
  ])('leads to the page of the server', async (next, action) => {
    render(<StartOffer next={next} />)
    expect(await screen.findByRole('link', { name: action })).toHaveAttribute('href', '/app/organization/file-server')
  })

  it('makes room for what else stands there once somebody said no, and comes back for the next step', async () => {
    const { rerender } = render(<StartOffer next={{ step: 'connect' }}>something else</StartOffer>)
    await screen.findByTestId('file-server-start-offer')
    expect(screen.queryByText('something else')).toBeNull()
    await userEvent.click(screen.getByRole('button'))
    expect(screen.getByText('something else')).toBeVisible()
    rerender(<StartOffer key="link" next={{ step: 'link', serverId: 'server-1', serverName: 'SRV-BUERO' }} />)
    expect(await screen.findByTestId('file-server-start-offer')).toHaveTextContent('SRV-BUERO')
  })
})
