import { readFileSync } from 'node:fs'
import { BASELINE_PARTY_ASSIGNERS, BASELINE_TOPIC_ASSIGNERS } from '../bff/mail-sorting/baselines'
import { GoldSetError, parseGoldSet } from '../bff/mail-sorting/gold-set'
import { replay } from '../bff/mail-sorting/replay'

const path = process.argv[2] ?? new URL('../bff/mail-sorting/__fixtures__/lindenstrasse.gold.json', import.meta.url).pathname

try {
  const set = parseGoldSet(JSON.parse(readFileSync(path, 'utf8')))
  const report = replay(set, { parties: BASELINE_PARTY_ASSIGNERS, topics: BASELINE_TOPIC_ASSIGNERS })
  // oxlint-disable-next-line no-console -- the report is the script's output
  console.log(JSON.stringify(report, null, 2))
} catch (error) {
  if (!(error instanceof GoldSetError)) throw error
  console.error(error.message)
  process.exit(2)
}
