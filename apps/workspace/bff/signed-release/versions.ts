export const DOTTED_VERSION = /^\d{1,9}(?:\.\d{1,9}){1,3}$/

const parts = (version: string): number[] => version.split('.').map(Number)

/** A version that is no dotted number, such as one built by hand, is never later and never earlier. */
export function isLaterVersion(candidate: string, than: string): boolean {
  if (!DOTTED_VERSION.test(candidate) || !DOTTED_VERSION.test(than)) return false
  const [left, right] = [parts(candidate), parts(than)]
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}
