import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'

const save = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/adapters/api/member-connectors-client', () => ({ saveMemberConnectorsAllowed: save }))

import { toast } from 'sonner'
import { MemberConnectorsCard } from './member-connectors-card'

beforeEach(() => vi.clearAllMocks())

describe('the office switch for members’ own connectors', () => {
  test('saves what was chosen', async () => {
    save.mockResolvedValue(false)
    render(<MemberConnectorsCard canEdit initial />)
    await userEvent.click(screen.getByRole('switch'))

    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(save).toHaveBeenCalledWith(false)
    expect(screen.getByRole('switch')).not.toBeChecked()
  })

  test('goes back when it was not saved', async () => {
    save.mockRejectedValue(new Error('offline'))
    render(<MemberConnectorsCard canEdit initial />)
    await userEvent.click(screen.getByRole('switch'))

    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(screen.getByRole('switch')).toBeChecked()
  })

  test('is only read by someone who may not change it', () => {
    render(<MemberConnectorsCard canEdit={false} initial />)
    expect(screen.getByRole('switch')).toBeDisabled()
  })
})
