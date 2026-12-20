import { render, screen } from '@/test-utils'
import { act } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import { useLayoutStore } from '@/features/layout/store'
import { NoSourcesBanner } from './NoSourcesBanner'

const WARNING = /No data sources selected/

describe('NoSourcesBanner', () => {
  beforeEach(() => {
    useLayoutStore.setState({
      enabledDataSourceIds: [],
      availableDataSources: null,
      knowledgeLayerAvailable: false,
      sourceCatalog: { phase: 'unknown' },
    })
  })

  test.each([{ phase: 'unknown' as const }, { phase: 'loading' as const }])(
    'says nothing while the source catalog is $phase',
    (sourceCatalog) => {
      useLayoutStore.setState({ sourceCatalog })
      render(<NoSourcesBanner isAuthenticated />)
      expect(screen.queryByText(WARNING)).toBeNull()
    }
  )

  test('warns when the catalog could not be read, since no source will be consulted', () => {
    useLayoutStore.setState({ sourceCatalog: { phase: 'failed', error: 'backend down' } })
    render(<NoSourcesBanner isAuthenticated />)
    expect(screen.getByText(WARNING)).toBeInTheDocument()
  })

  test('warns once the catalog is ready and holds no source', () => {
    useLayoutStore.setState({ sourceCatalog: { phase: 'ready' }, availableDataSources: [] })
    render(<NoSourcesBanner isAuthenticated />)
    expect(screen.getByText(WARNING)).toBeInTheDocument()
  })

  test('never shows on the way from loading to a catalog with sources', () => {
    useLayoutStore.setState({ sourceCatalog: { phase: 'loading' } })
    render(<NoSourcesBanner isAuthenticated />)
    expect(screen.queryByText(WARNING)).toBeNull()
    act(() => {
      useLayoutStore.setState({ sourceCatalog: { phase: 'ready' }, knowledgeLayerAvailable: true })
    })
    expect(screen.queryByText(WARNING)).toBeNull()
  })
})
