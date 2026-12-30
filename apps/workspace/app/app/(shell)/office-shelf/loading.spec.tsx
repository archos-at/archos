import { afterEach, describe, expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import OfficeLibraryLoading from './loading'

describe('the office shelf on its way', () => {
  afterEach(() => window.localStorage.clear())

  test('waits as its head over folders and tiles', () => {
    render(<OfficeLibraryLoading />)
    expect(screen.getByTestId('shelf-head-loading')).toBeInTheDocument()
    expect(screen.getAllByTestId('folder-card-skeleton').length).toBeGreaterThan(0)
    expect(screen.getAllByTestId('file-card-skeleton').length).toBeGreaterThan(0)
  })

  test('waits as a list for a reader who keeps a list', () => {
    window.localStorage.setItem('files.view', 'list')
    render(<OfficeLibraryLoading />)
    expect(screen.getByTestId('file-list-skeleton')).toBeInTheDocument()
  })
})
