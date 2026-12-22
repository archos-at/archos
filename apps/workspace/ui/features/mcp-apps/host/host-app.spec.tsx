import { expect, it, vi } from 'vitest'
import { act, screen } from '@/test-utils'

vi.mock('@modelcontextprotocol/ext-apps/react-with-deps', () => ({ useApp: () => ({ app: null, isConnected: false, error: null }) }))

import { mountView } from './host-app'

it('has something to measure before the host answers, so the frame never reports a height of 0', () => {
  document.body.innerHTML = '<div id="root"></div>'
  act(() => mountView({ name: 'site-plan', View: () => null }))
  expect(screen.getByTestId('mcp-app-waiting')).toBeInTheDocument()
})
