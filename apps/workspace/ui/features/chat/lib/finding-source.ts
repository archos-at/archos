import type { ConfidenceFinding } from '@/lib/conversations/confidence-check'

const RECORD_NAMES = /^[a-z]+(?:[-_][a-z]+)*(?: \([^)]*\))?(?:, [a-z]+(?:[-_][a-z]+)*(?: \([^)]*\))?)*$/

export const namesAPlace = (source: string): boolean => !RECORD_NAMES.test(source)

export const heldAgainstASource = ({ source }: Pick<ConfidenceFinding, 'source'>): boolean =>
  source.trim() !== '' && source.trim() !== 'none'
