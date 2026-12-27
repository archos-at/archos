import { useEffect, useState } from 'react'
import { signInLink, type SignInLink } from '@/shared/session/sign-in-beside'

/** `asking` renews the address when the question appears, as the page may have moved on since it was drawn. */
export function useSignInLink(asking = true): SignInLink & { inside: boolean } {
  const [place, setPlace] = useState({ inside: false, here: '/app' })
  useEffect(() => {
    if (!asking) return
    setPlace({ inside: 'CadHost' in window, here: `${window.location.pathname}${window.location.search}` })
  }, [asking])
  return { ...signInLink(place.inside, place.here), inside: place.inside }
}
