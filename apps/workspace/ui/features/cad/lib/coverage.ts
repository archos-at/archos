import { messagesInAnyLocale } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadCoverage } from '@/lib/cad/wire'

export interface CoverageLine {
  type: string | null
  inModel: number
  inFile: number
}

const missing = ({ inModel, inFile }: CoverageLine): number => Math.max(0, inModel - inFile)

/** One line per type a person has a word for, the others together, with the most missing first. */
export function coverageLines(coverage: readonly CadCoverage[]): CoverageLine[] {
  const lines = new Map<string | null, CoverageLine>()
  for (const { type, inModel, inFile } of coverage) {
    if (inModel === 0) continue
    const named = Object.hasOwn(messagesInAnyLocale(cadCopy).types, type) ? type : null
    const line = lines.get(named) ?? { type: named, inModel: 0, inFile: 0 }
    lines.set(named, {
      type: named,
      inModel: line.inModel + inModel,
      inFile: line.inFile + Math.min(inFile, inModel),
    })
  }
  return [...lines.values()].sort((a, b) => missing(b) - missing(a) || b.inModel - a.inModel)
}
