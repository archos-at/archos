import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { FIXTURE_DEVICES, pushFixture } from './fixtures'
import { NotificationSettingsView } from './notification-settings'
import { PRODUCT_NAME } from '@/lib/brand'

describe('NotificationSettingsView', () => {
  test('where the deployment sends no notifications, it still decides what lands in the inbox, and promises no push', () => {
    render(<NotificationSettingsView push={pushFixture({ phase: 'off' })} />)
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('inbox-rule-activity')).getAllByRole('radio').map((option) => option.textContent)).toEqual(['Off', 'Inbox'])
    expect(screen.getByTestId('inbox-rule-requests')).toHaveTextContent('Always arrives')
  })

  test('shows no choice as the person’s own before it was read', () => {
    render(<NotificationSettingsView push={pushFixture({ phase: 'denied', preferencesKnown: false })} />)
    expect(screen.getByText('Your settings could not be loaded.')).toBeInTheDocument()
    expect(screen.queryByTestId('inbox-rule-activity')).not.toBeInTheDocument()
  })

  test.each([
    ['unsupported', 'This browser cannot show notifications'],
    ['needs-install', `Add ${PRODUCT_NAME} to your Home Screen first`],
    ['denied', `Notifications are blocked for ${PRODUCT_NAME}`],
  ] as const)('explains %s instead of offering a switch that does nothing', (phase, title) => {
    render(<NotificationSettingsView push={pushFixture({ phase })} />)
    expect(screen.getByText(title)).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Notify me on this device' })).not.toBeInTheDocument()
  })

  test('tells an iPhone how to install and a blocked browser how to allow', () => {
    const { rerender } = render(<NotificationSettingsView push={pushFixture({ phase: 'needs-install' })} />)
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument()
    rerender(<NotificationSettingsView push={pushFixture({ phase: 'denied' })} />)
    expect(screen.getByText(/set Notifications to Allow and reload/)).toBeInTheDocument()
  })

  test('turns this device on from the switch, and off again', async () => {
    const enable = vi.fn(async () => undefined)
    const disable = vi.fn(async () => undefined)
    const { rerender } = render(<NotificationSettingsView push={pushFixture({ enable, disable })} />)
    const toggle = screen.getByRole('switch', { name: 'Notify me on this device' })
    expect(toggle).not.toBeChecked()
    await userEvent.click(toggle)
    expect(enable).toHaveBeenCalledTimes(1)

    rerender(
      <NotificationSettingsView
        push={pushFixture({ enable, disable, thisDeviceOn: true, thisDeviceId: 'd-iphone', devices: FIXTURE_DEVICES })}
      />
    )
    expect(screen.getByRole('switch', { name: 'Notify me on this device' })).toBeChecked()
    await userEvent.click(screen.getByRole('switch', { name: 'Notify me on this device' }))
    expect(disable).toHaveBeenCalledTimes(1)
  })

  test('lists the devices, marks this one, and removes one by its id', async () => {
    const removeDevice = vi.fn(async () => undefined)
    render(
      <NotificationSettingsView
        push={pushFixture({ devices: FIXTURE_DEVICES, thisDeviceOn: true, thisDeviceId: 'd-iphone', removeDevice })}
      />
    )
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(within(rows[0]!).getByText('This device')).toBeInTheDocument()
    expect(within(rows[2]!).getByText('Nothing delivered yet')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remove Chrome auf Windows' }))
    expect(removeDevice).toHaveBeenCalledWith('d-laptop')
  })

  test('shows the empty list, and the choices all the same, before any device exists', () => {
    render(<NotificationSettingsView push={pushFixture()} />)
    expect(screen.getByText('No device receives notifications yet.')).toBeInTheDocument()
    expect(screen.getByTestId('inbox-rule-activity')).toHaveAttribute('data-rule', 'inbox')
    expect(screen.queryByRole('switch', { name: 'Show content on the lock screen' })).not.toBeInTheDocument()
  })

  test('changes a category and the lock-screen preview through the preferences', async () => {
    const updatePreferences = vi.fn(async () => undefined)
    render(
      <NotificationSettingsView
        push={pushFixture({ devices: FIXTURE_DEVICES, thisDeviceOn: true, thisDeviceId: 'd-iphone', updatePreferences })}
      />
    )
    expect(screen.getByTestId('inbox-rule-requests')).toHaveAttribute('data-rule', 'push')
    expect(screen.queryByTestId('inbox-rule-requests-off')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('inbox-rule-activity-push'))
    expect(updatePreferences).toHaveBeenLastCalledWith({ inbox: { activity: true }, categories: { activity: true } })
    await userEvent.click(screen.getByTestId('inbox-rule-activity-off'))
    expect(updatePreferences).toHaveBeenLastCalledWith({ inbox: { activity: false } })
    await userEvent.click(screen.getByRole('switch', { name: 'Show content on the lock screen' }))
    expect(updatePreferences).toHaveBeenLastCalledWith({ showContent: false })
  })

  test('says so when an action failed', () => {
    render(<NotificationSettingsView push={pushFixture({ error: 'enable' })} />)
    expect(screen.getByRole('alert')).toHaveTextContent('could not be turned on')
  })

  test('holds the device switch while an action is running', () => {
    render(<NotificationSettingsView push={pushFixture({ busy: true, devices: FIXTURE_DEVICES })} />)
    expect(screen.getByRole('switch', { name: 'Notify me on this device' })).toBeDisabled()
  })
})
