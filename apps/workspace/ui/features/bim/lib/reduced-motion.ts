import { prefersReducedMotion } from '@/components/motion'

export function cameraMoveDuration(): number | undefined {
  return prefersReducedMotion() ? 0 : undefined
}
