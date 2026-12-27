import type { CompareRegion } from '../types'

export const regionSelector = (number: number): string => `[data-testid="compare-region"][data-region="${number}"]`

export const middleOf = ({ x, w }: CompareRegion): number => Math.round((x + w / 2) * 100)

export const findingSelector = (key: string): string =>
  `:is([data-testid="compare-finding-place"], [data-testid="compare-opening-place"])[data-finding="${key}"]`

export function markErrorKey(status: number | null): 'compare.markNotRead' | 'compare.markUnavailable' | 'compare.markFailed' {
  if (status === 409) return 'compare.markNotRead'
  if (status === 502 || status === 503) return 'compare.markUnavailable'
  return 'compare.markFailed'
}
