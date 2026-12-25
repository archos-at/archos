import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'

const saves = vi.hoisted(() => ({ memberConnectors: vi.fn(), confidentialRelease: vi.fn() }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/adapters/api/member-connectors-client', () => ({ saveMemberConnectorsAllowed: saves.memberConnectors }))
vi.mock('@/adapters/api/confidential-release-client', () => ({ saveConfidentialReleaseForbidden: saves.confidentialRelease }))

import { toast } from 'sonner'
import { OfficeSwitchCard } from './office-switch-card'

beforeEach(() => vi.clearAllMocks())

describe.each([
  ['memberConnectors', 'Members may add their own connectors'],
  ['confidentialRelease', 'Forbid releasing confidential content'],
] as const)('the office switch %s', (kind, name) => {
  test('saves what was chosen', async () => {
    saves[kind].mockResolvedValue(false)
    render(<OfficeSwitchCard kind={kind} canEdit initial />)
    await userEvent.click(screen.getByRole('switch', { name }))

    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(saves[kind]).toHaveBeenCalledWith(false)
    expect(screen.getByRole('switch')).not.toBeChecked()
  })

  test('goes back when it was not saved', async () => {
    saves[kind].mockRejectedValue(new Error('offline'))
    render(<OfficeSwitchCard kind={kind} canEdit initial />)
    await userEvent.click(screen.getByRole('switch'))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(screen.getByRole('switch')).toBeChecked()
  })

  test('is only read by someone who may not change it', () => {
    render(<OfficeSwitchCard kind={kind} canEdit={false} initial />)
    expect(screen.getByRole('switch')).toBeDisabled()
  })
})
