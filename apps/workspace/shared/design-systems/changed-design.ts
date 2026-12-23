import { followAccent } from '../document-design/compiler/accent-ground.mjs'

type Values = Record<string, unknown>

const isValues = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value)

function languageAfter(before: unknown, sent: unknown): unknown {
  return isValues(before) && isValues(sent) ? { ...before, ...sent } : sent
}

/** A design as sent, with what follows from it: choices it leaves out stay as they are, and an accent alone brings its ground along. */
export function changedDesign<T extends Values>(before: T, sent: T): T {
  const followed = followAccent(before, sent) as T
  if (!('language' in before)) return followed
  return { ...followed, language: 'language' in sent ? languageAfter(before.language, sent.language) : before.language }
}
