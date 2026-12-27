import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const replace = vi.fn()
const signIn = vi.fn()
let code = 'SessionExpired'
let isAuthenticated = false

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams({ error: code }),
}))
vi.mock('@/shared/context', () => ({ useAppConfig: () => ({ authRequired: true }) }))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ signIn, isAuthenticated }) }))

const { default: AuthErrorPage } = await import('./page')

beforeEach(() => {
  replace.mockReset()
  code = 'SessionExpired'
  isAuthenticated = false
})

describe('the sign-in error page', () => {
  test('leads on to the workspace once the person signed in, in this tab or another', () => {
    isAuthenticated = true
    render(<AuthErrorPage />)

    expect(replace).toHaveBeenCalledWith('/app')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('stays while nobody is signed in', () => {
    render(<AuthErrorPage />)

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })

  test('still tells a signed-in person about a failure that is not a lost sign-in', () => {
    code = 'AccessDenied'
    isAuthenticated = true
    render(<AuthErrorPage />)

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })
})
