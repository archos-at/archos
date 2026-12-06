import { v5 as uuidv5 } from 'uuid'

export const DEFAULT_DAILY_LIMIT = 25
export const DEFAULT_MAX_BATCH = 10

function nonNegativeInt(raw: string | undefined, fallback: number): number {
  const value = Number.parseInt(raw ?? '', 10)
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

export const documentCheckDailyLimit = (
  env: Record<string, string | undefined> = process.env
): number => nonNegativeInt(env.DOCUMENT_CHECK_DAILY_LIMIT, DEFAULT_DAILY_LIMIT)

export const documentCheckMaxBatch = (
  env: Record<string, string | undefined> = process.env
): number => nonNegativeInt(env.DOCUMENT_CHECK_MAX_BATCH, DEFAULT_MAX_BATCH)

export function documentCheckId(documentId: string, versionKey: string): string {
  return uuidv5(`grid:document-check:${documentId}:${versionKey}`, uuidv5.URL)
}
