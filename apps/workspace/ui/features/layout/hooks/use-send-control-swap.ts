import { useLayoutEffect, useRef } from 'react'

export function useSendControlSwappedAt(sendStops: boolean) {
  const jobRef = useRef(sendStops)
  const swappedAtRef = useRef(Number.NEGATIVE_INFINITY)
  useLayoutEffect(() => {
    if (jobRef.current === sendStops) return
    jobRef.current = sendStops
    swappedAtRef.current = performance.now()
  }, [sendStops])
  return swappedAtRef
}
