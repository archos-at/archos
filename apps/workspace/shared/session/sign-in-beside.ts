export const SIGNED_IN_CHANNEL = 'signed-in-again'

export const SIGNED_IN_PATH = '/auth/signed-in'

export const SIGN_IN_BESIDE_THE_PAGE = `/api/auth/signin?returnPathname=${encodeURIComponent(SIGNED_IN_PATH)}`

export interface SignInLink {
  href: string
  target?: '_blank'
  rel?: 'opener'
}

/** A page inside another program has no second tab: it signs in where it is, and comes back to where it was. */
export const signInLink = (inside: boolean, here: string): SignInLink =>
  inside
    ? { href: `/api/auth/signin?returnPathname=${encodeURIComponent(here)}` }
    : { href: SIGN_IN_BESIDE_THE_PAGE, target: '_blank', rel: 'opener' }
