import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { PlatformConnect } from './platform-connect'
import { PLATFORM_CONNECT_FIXTURES as F } from './fixtures'

const RUNBOOK = 'https://example.test/runbook'

describe('PlatformConnect', () => {
  test('the Cursor tab shows the mcp.json entry for that server', async () => {
    render(<PlatformConnect state={F.both} runbookHref={RUNBOOK} />)

    const langfuse = screen.getByTestId('platform-connect-server-langfuse')
    await userEvent.click(within(langfuse).getByRole('tab', { name: 'Cursor' }))
    expect(within(langfuse).getByText(/"mcpServers"/)).toHaveTextContent(`"url": "${F.both.servers[0].url}"`)
  })

  test('gateway not rolled out: a notice, no address', () => {
    render(<PlatformConnect state={F.consoleOnly} runbookHref={RUNBOOK} />)

    expect(screen.getByTestId('platform-connect-cluster-notice')).toHaveTextContent('Not rolled out in this environment')
    expect(screen.queryByText(/platform-mcp\./)).not.toBeInTheDocument()
  })

  test('no external sign-in: the console says so instead of offering an address that is refused', () => {
    render(<PlatformConnect state={F.neither} runbookHref={RUNBOOK} />)

    expect(screen.getByTestId('platform-connect-console-notice')).toHaveTextContent('Not set up in this installation')
    expect(screen.queryByTestId('platform-connect-console-setup')).not.toBeInTheDocument()
    expect(screen.getByTestId('platform-connect-console')).toHaveTextContent('What your agent can do here')
  })
})
