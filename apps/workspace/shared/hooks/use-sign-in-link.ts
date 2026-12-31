import { useEffect, useState, type MouseEvent } from 'react'
import { signInLink, type SignInLink } from '@/shared/session/sign-in-beside'

interface SignInHere extends SignInLink {
  inside: boolean
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void
}

const isInside = (): boolean => 'CadHost' in window
const placeNow = (): string => `${window.location.pathname}${window.location.search}`

/** `asking` renews the address when the question appears, and the press renews it once more: the page may have moved on under it. */
export function useSignInLink(asking = true): SignInHere {
  const [place, setPlace] = useState({ inside: false, here: '/app' })
  useEffect(() => {
    if (!asking) return
    setPlace({ inside: isInside(), here: placeNow() })
  }, [asking])
  return {
    ...signInLink(place.inside, place.here),
    inside: place.inside,
    onClick: ({ currentTarget }) => currentTarget.setAttribute('href', signInLink(isInside(), placeNow()).href),
  }
}
