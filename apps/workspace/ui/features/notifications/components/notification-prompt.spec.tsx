import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { pushFixture } from './fixtures'
import { NotificationPromptView, promptIsDue } from './notification-prompt'

describe('when the inbox offers notifications', () => {
  test.each([
    ['ready, not on, not dismissed', { phase: 'ready', deviceList: 'ready', thisDeviceOn: false }, false, true],
    ['the devices are still being read', { phase: 'ready', deviceList: 'loading', thisDeviceOn: false }, false, false],
    ['already on for this device', { phase: 'ready', deviceList: 'ready', thisDeviceOn: true }, false, false],
    ['dismissed', { phase: 'ready', deviceList: 'ready', thisDeviceOn: false }, true, false],
    ['blocked in the browser', { phase: 'denied', deviceList: 'ready', thisDeviceOn: false }, false, false],
    ['an iPhone outside the Home Screen', { phase: 'needs-install', deviceList: 'ready', thisDeviceOn: false }, false, false],
    ['a browser that cannot', { phase: 'unsupported', deviceList: 'ready', thisDeviceOn: false }, false, false],
    ['the deployment sends none', { phase: 'off', deviceList: 'ready', thisDeviceOn: false }, false, false],
    ['still reading', { phase: 'loading', deviceList: 'ready', thisDeviceOn: false }, false, false],
  ] as const)('%s -> %s', (_label, state, dismissed, due) => {
    expect(promptIsDue(state, dismissed)).toBe(due)
  })
})

describe('NotificationPromptView', () => {
  test('offers, and turns on only from the button', async () => {
    const enable = vi.fn(async () => undefined)
    render(<NotificationPromptView push={pushFixture({ enable })} dismissed={false} onDismiss={() => undefined} />)
    expect(enable).not.toHaveBeenCalled()
    expect(screen.getByText('Get notified when something arrives?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(enable).toHaveBeenCalledTimes(1)
  })

  test('where the browser refused, leads to the page that says how to allow it', () => {
    render(<NotificationPromptView push={pushFixture({ phase: 'denied' })} dismissed={false} onDismiss={() => undefined} />)
    expect(screen.getByRole('link', { name: 'Notifications are blocked – here is how to turn them on' })).toHaveAttribute(
      'href',
      '/app/profile'
    )
    expect(screen.queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument()
  })

  test('a person who said „Not now“ is not shown the blocked line either', () => {
    const { container } = render(
      <NotificationPromptView push={pushFixture({ phase: 'denied' })} dismissed onDismiss={() => undefined} />
    )
    expect(container).toBeEmptyDOMElement()
  })
})
