import { describe, expect, test, vi } from 'vitest'
import { render } from '@/test-utils'

import { HandbackOffer } from './HandbackOffer'

describe('HandbackOffer — the way on, once the colleague has answered', () => {
  test('renders nothing with nobody to name — there is no honest offer to make', () => {
    const { container } = render(
      <HandbackOffer people={[]} onAccept={vi.fn()} onDismiss={vi.fn()} />,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
