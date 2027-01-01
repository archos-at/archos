import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import { InvitedToOffice } from './invited-to-office'

const post = vi.fn()
const assign = vi.fn()
const OFFICE = { id: 'inv_1', officeName: 'Studio Nord', email: 'anna@office.example' }
const join = () => userEvent.click(screen.getByRole('button', { name: /Join Studio Nord/ }))

beforeEach(() => {
  assign.mockReset()
  post.mockReset().mockResolvedValue(Response.json({ entered: true }))
  vi.stubGlobal('fetch', post)
  vi.spyOn(window.location, 'assign').mockImplementation(assign)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('an office that waits for the person', () => {
  it('is joined with one press and opens', async () => {
    render(<InvitedToOffice invitations={[OFFICE]} onCreateOwn={vi.fn()} />)
    await join()
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/app'))
    expect(JSON.parse(post.mock.calls[0]![1].body)).toEqual({ invitationId: 'inv_1' })
  })

  it('leads to the sign-in when the office asks for one of its own', async () => {
    post.mockResolvedValue(Response.json({ entered: false }))
    render(<InvitedToOffice invitations={[OFFICE]} />)
    await join()
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/api/auth/signin'))
  })

  it.each([
    ['the invitation was withdrawn', () => post.mockResolvedValue(new Response(null, { status: 409 })), /no longer open/],
    ['there is no connection', () => post.mockRejectedValue(new TypeError('Failed to fetch')), /No connection/],
    ['the sign-in expired', () => post.mockResolvedValue(new Response(null, { status: 401 })), /sign-in has expired/],
    ['the service failed', () => post.mockResolvedValue(new Response(null, { status: 500 })), /did not work/],
  ])('says what to do when %s, and can be pressed again', async (_, arrange, words) => {
    arrange()
    render(<InvitedToOffice invitations={[OFFICE]} />)
    await join()
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Join Studio Nord/ })).not.toHaveAttribute('aria-disabled')
    expect(assign).not.toHaveBeenCalled()
  })

  it('offers a new organization only where people may create one', () => {
    const { rerender } = render(<InvitedToOffice invitations={[OFFICE]} onCreateOwn={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Create a new organization instead' })).toBeInTheDocument()
    rerender(<InvitedToOffice invitations={[OFFICE]} />)
    expect(screen.queryByRole('button', { name: 'Create a new organization instead' })).toBeNull()
  })
})
