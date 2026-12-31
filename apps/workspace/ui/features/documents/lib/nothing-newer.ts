import type { OriginNow } from '@/lib/file-server/wire'

/** Whether the office's server holds this plan, or one called alike, and nothing later. False also where it could not say, or knows no such plan. */
export function serverHasNothingNewer({ origin, standing, sawEveryAlike, alike = [] }: OriginNow, planDate: string | null): boolean {
  if (standing) return (standing.state === 'same' || standing.state === 'behind') && standing.likely === null
  if (origin || !sawEveryAlike || alike.length === 0) return false
  return alike.every(({ modified, newer, perhapsNewer }) => !newer && !perhapsNewer && planDate !== null && modified.slice(0, 10) <= planDate)
}
