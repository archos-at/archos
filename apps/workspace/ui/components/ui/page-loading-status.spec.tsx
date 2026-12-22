import { act, startTransition, Suspense, use, useState, type JSX } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PageLoadingStatus } from './page-loading-status'

const connection = vi.hoisted(() => ({ gone: false }))
vi.mock('next/offline', () => ({ useOffline: () => connection.gone }))

const target = new Promise<never>(() => {})
let jump: () => void

function Target(): never {
  return use(target)
}

function App(): JSX.Element {
  const [open, setOpen] = useState('files')
  jump = () => startTransition(() => setOpen('settings'))
  if (open === 'files') return <p>files</p>
  return (
    <Suspense key={open} fallback={<PageLoadingStatus>Loading</PageLoadingStatus>}>
      <Target />
    </Suspense>
  )
}

afterEach(() => {
  connection.gone = false
})

const openThenJump = async (): Promise<void> => {
  await act(async () => void render(<Suspense fallback="blank"><App /></Suspense>))
  await act(async () => jump())
}

it('shows the loading state of a jump while the server answers', async () => {
  await openThenJump()
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  expect(screen.queryByText('files')).not.toBeInTheDocument()
})

it('keeps the open page when the jump cannot load', async () => {
  connection.gone = true
  await openThenJump()
  expect(screen.getByText('files')).toBeVisible()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('stays once it stands, when the connection goes after the jump', async () => {
  const shown = render(<Suspense fallback="blank"><PageLoadingStatus>Loading</PageLoadingStatus></Suspense>)
  connection.gone = true
  await act(async () => shown.rerender(<Suspense fallback="blank"><PageLoadingStatus>Loading</PageLoadingStatus></Suspense>))
  expect(screen.getByRole('status')).toBeVisible()
})
