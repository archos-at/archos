import { render, screen } from '@/test-utils'
import { act } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { useLayoutStore } from '../../store'
import { SourceBasisTrigger } from './SourceBasisTrigger'

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ idToken: null }) }))

const WEB = { id: 'web_search', name: 'Web', requires_auth: false } as never

describe('SourceBasisTrigger', () => {
  beforeEach(() => {
    useLayoutStore.setState({
      availableDataSources: null,
      enabledDataSourceIds: [],
      knowledgeLayerAvailable: false,
      activeSourcePreset: null,
      sourceCatalog: { phase: 'ready' },
    })
  })

  // The composer mounts with every switch of project or scope; the label it shows then is where things stand,
  // not a change, so it stands at once (it slid 4px in from the right on every mount).
  test('a single basis label mounts standing, without its entrance', () => {
    render(<SourceBasisTrigger />)
    const label = screen.getByRole('button').querySelector<HTMLElement>('span.inline-flex span.inline-flex')
    expect(label).not.toBeNull()
    expect(label!.style.opacity).not.toBe('0')
    expect(label!.style.transform).not.toMatch(/translateX\(4px\)/)
  })

  test('names no basis while the source catalog loads, so it never reads "Project knowledge only" first', () => {
    useLayoutStore.setState({ sourceCatalog: { phase: 'loading' } })
    render(<SourceBasisTrigger />)
    expect(screen.getByTestId('source-basis-pending')).toBeInTheDocument()
    expect(screen.queryByText('Project knowledge only')).toBeNull()
    expect(screen.getByRole('button')).toHaveAccessibleName(/Loading data sources/)
  })

  test('shows the basis once the catalog arrives', () => {
    useLayoutStore.setState({ sourceCatalog: { phase: 'loading' } })
    render(<SourceBasisTrigger />)
    act(() => {
      useLayoutStore.setState({
        sourceCatalog: { phase: 'ready' },
        availableDataSources: [WEB],
        enabledDataSourceIds: ['web_search'],
      })
    })
    expect(screen.queryByTestId('source-basis-pending')).toBeNull()
    expect(screen.getByText('All sources')).toBeInTheDocument()
  })
})
