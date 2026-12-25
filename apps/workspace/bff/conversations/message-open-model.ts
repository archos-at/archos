export const OPEN_MODEL_LINKS = ['other_project', 'no_project'] as const
export type OpenModelLink = (typeof OPEN_MODEL_LINKS)[number]

export interface StoredOpenModel {
  name: string
  link: OpenModelLink
}

const MAX_NAME_CHARS = 200

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isLink = (value: unknown): value is OpenModelLink =>
  typeof value === 'string' && (OPEN_MODEL_LINKS as readonly string[]).includes(value)

export function sanitizeOpenModel(input: unknown): StoredOpenModel | undefined {
  if (!isRecord(input) || typeof input.name !== 'string' || !isLink(input.link)) return undefined
  const name = input.name.trim().slice(0, MAX_NAME_CHARS)
  return name ? { name, link: input.link } : undefined
}
