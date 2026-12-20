import { describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'

import { EngagementNotice } from './EngagementNotice'
import { PRODUCT_NAME } from '@/lib/brand'

describe('EngagementNotice', () => {
  test('an offer nobody may accept is not shown at all', () => {
    const { container } = render(
      <EngagementNotice mode="ask" suggestion="mention" onChange={vi.fn()} canChange={false} />,
    )
    expect(container).toBeEmptyDOMElement()
  })

  test('a refused change says so — a control that silently does nothing reads as broken', async () => {
    const user = userEvent.setup()
    render(<EngagementNotice mode="mention" onChange={vi.fn().mockResolvedValue(false)} />)

    await user.click(screen.getByRole('button', { name: `Let ${PRODUCT_NAME} answer everything` }))

    expect(await screen.findByRole('alert')).toHaveTextContent('That could not be changed.')
  })

  test('a thrown change is reported too, not swallowed', async () => {
    const user = userEvent.setup()
    render(
      <EngagementNotice
        mode="mention"
        onChange={vi.fn().mockRejectedValue(new Error('offline'))}
      />,
    )

    await user.click(screen.getByRole('button', { name: `Let ${PRODUCT_NAME} answer everything` }))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
