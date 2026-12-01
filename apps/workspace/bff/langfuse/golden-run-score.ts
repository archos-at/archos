import 'server-only'

import type { GoldenCase, GoldenCaseResult, GoldenCheck, GoldenScores } from '@/lib/base-knowledge/wire/golden-case'
import { langfuseApiConfig } from './config'
import { clientFor, upsertScore } from './feedback-score'

export const GOLDEN_CASES_DATASET = 'golden-cases'

type ScoreRequest = Parameters<typeof upsertScore>[2]

export function goldenDatasetRunName(runId: string): string | null {
  return langfuseApiConfig() ? `golden-${runId}` : null
}

export const goldenDatasetItemId = (countryId: string, key: string) => `golden-case-${countryId.toLowerCase()}-${key}`

const failedChecks = (checks: GoldenCheck[]) =>
  checks
    .filter((check) => !check.passed && check.decides)
    .map((check) => `${check.turn ? `turn ${check.turn} ` : ''}${check.kind}:${check.id}`)
    .join(', ')
    .slice(0, 500)

function scoresOn(
  traceId: string,
  scores: GoldenScores,
  checks: GoldenCheck[],
  ids: { suffix: string; metadata: Record<string, string | number> },
): ScoreRequest[] {
  const failed = failedChecks(checks)
  return Object.entries(scores).map(([name, value]) => ({
    id: `${name}-${ids.suffix}`,
    traceId,
    name,
    dataType: typeof value === 'boolean' ? ('BOOLEAN' as const) : ('NUMERIC' as const),
    value: typeof value === 'boolean' ? (value ? 1 : 0) : value,
    ...((name === 'golden-case-passed' || name === 'golden-turn-passed') && failed ? { comment: failed } : {}),
    metadata: ids.metadata,
  }))
}

export function toGoldenScores(input: { runId: string; countryId: string; key: string; traceId: string; result: GoldenCaseResult }): ScoreRequest[] {
  const metadata = { golden_run_id: input.runId, golden_case: input.key, country_id: input.countryId }
  const suffix = `${input.runId}-${input.key}`
  if (!input.result.turns) return scoresOn(input.traceId, input.result.scores, input.result.checks, { suffix, metadata })
  const verdict = input.result.scores['golden-case-passed']
  return [
    ...input.result.turns.flatMap((turn) =>
      turn.traceId ? scoresOn(turn.traceId, turn.scores, turn.checks, { suffix: `${suffix}-turn-${turn.turn}`, metadata: { ...metadata, golden_turn: turn.turn } }) : [],
    ),
    ...(verdict === undefined ? [] : scoresOn(input.traceId, { 'golden-case-passed': verdict }, input.result.checks, { suffix, metadata })),
  ]
}

export async function recordGoldenScores(input: { runId: string; countryId: string; golden: GoldenCase; result: GoldenCaseResult }): Promise<void> {
  const config = langfuseApiConfig()
  const traceId = input.result.traceId
  if (!config || !traceId) return
  const key = input.golden.key
  try {
    const api = clientFor(config).api
    const datasetItemId = goldenDatasetItemId(input.countryId, key)
    await api.datasets.create({ name: GOLDEN_CASES_DATASET, description: 'Golden cases of every country: platform records of type golden_case, written by golden runs.' })
    await api.datasetItems.create({
      datasetName: GOLDEN_CASES_DATASET,
      id: datasetItemId,
      input: {
        question: input.golden.question,
        language: input.golden.language,
        context: input.golden.context,
        ...(input.golden.followUps.length > 0 ? { followUps: input.golden.followUps.map((followUp) => followUp.question) } : {}),
      },
      expectedOutput: {
        expected: input.golden.expected,
        mustNot: input.golden.mustNot,
        ...(input.golden.followUps.length > 0 ? { followUps: input.golden.followUps.map(({ expected, mustNot }) => ({ expected, mustNot })) } : {}),
      },
      metadata: { country_id: input.countryId, tags: input.golden.tags },
    })
    await api.datasetRunItems.create({
      runName: `golden-${input.runId}`,
      datasetItemId,
      traceId,
      metadata: { country_id: input.countryId, golden_run_id: input.runId },
    })
    await Promise.all(toGoldenScores({ runId: input.runId, countryId: input.countryId, key, traceId, result: input.result }).map((score) => upsertScore(config, String(score.id), score)))
  } catch (error) {
    console.warn(`[Langfuse] golden run ${input.runId} could not record case ${key} (non-fatal):`, error)
  }
}
