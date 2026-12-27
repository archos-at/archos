import { useSyncExternalStore } from 'react'
import { signInWait, subscribeToSignInWait, type SignInWait } from '@/shared/session/sign-in-wait'

export function useSignInWait(): SignInWait {
  return useSyncExternalStore(subscribeToSignInWait, signInWait, () => 'none')
}
