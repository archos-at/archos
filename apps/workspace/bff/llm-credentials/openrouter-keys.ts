import 'server-only'
import { z } from 'zod'
import { ServiceUnavailableError } from '@/lib/api/errors'

const REQUEST_TIMEOUT_MS = 15_000
const KEYS_PER_PAGE = 100
const MAX_KEY_PAGES = 100

const createdKeySchema = z.object({ key: z.string().min(1), data: z.object({ hash: z.string().min(1) }) })

const keySchema = z.object({
  hash: z.string().min(1),
  disabled: z.boolean(),
  limit: z.number().nullable(),
  usage_monthly: z.number(),
  name: z.string(),
  created_at: z.string(),
})
const keyPageSchema = z.object({ data: z.array(keySchema) })

const creditsSchema = z.object({ data: z.object({ total_credits: z.number(), total_usage: z.number() }) })

export interface CreatedOpenrouterKey {
  apiKey: string
  hash: string
}

export interface OpenrouterKey {
  hash: string
  disabled: boolean
  limitUsd: number | null
  usedThisMonthUsd: number
  office: string | null
  createdAt: Date
}

const OFFICE_KEY_NAME = /^office (org_[A-Za-z0-9]+)$/

function managementKey(): string {
  return (process.env.OPENROUTER_MANAGEMENT_KEY ?? '').trim()
}

const workspaceId = (): string => (process.env.OPENROUTER_WORKSPACE_ID ?? '').trim()

export function managesOpenrouterKeys(): boolean {
  return managementKey() !== ''
}

async function manage<T>(answer: z.ZodType<T>, path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  if (!managesOpenrouterKeys()) throw new ServiceUnavailableError('This deployment holds no key to manage OpenRouter keys with')
  const base = (process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').replace(/\/$/, '')
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${managementKey()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  }).catch(() => {
    throw new ServiceUnavailableError('OpenRouter could not be reached to manage a key')
  })
  if (!response.ok) throw new ServiceUnavailableError(`OpenRouter refused to manage a key (HTTP ${response.status})`)
  const parsed = answer.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new ServiceUnavailableError(`OpenRouter answered ${method} ${path.split('?')[0]} in a shape we do not know`)
  return parsed.data
}

export async function createOpenrouterKey(organizationId: string, limitUsd: number): Promise<CreatedOpenrouterKey> {
  const { key, data } = await manage(createdKeySchema, '/keys', 'POST', {
    name: `office ${organizationId}`,
    limit: limitUsd,
    limit_reset: 'monthly',
    ...(workspaceId() && { workspace_id: workspaceId() }),
  })
  return { apiKey: key, hash: data.hash }
}

const keyPath = (hash: string): string => `/keys/${encodeURIComponent(hash)}`

export async function deleteOpenrouterKey(hash: string): Promise<void> {
  await manage(z.unknown(), keyPath(hash), 'DELETE')
}

export async function limitOpenrouterKey(hash: string, limitUsd: number): Promise<void> {
  await manage(z.unknown(), keyPath(hash), 'PATCH', { limit: limitUsd, limit_reset: 'monthly' })
}

export async function disableOpenrouterKey(hash: string): Promise<void> {
  await manage(z.unknown(), keyPath(hash), 'PATCH', { disabled: true })
}

export async function listOpenrouterKeys(): Promise<Map<string, OpenrouterKey>> {
  const keys = new Map<string, OpenrouterKey>()
  const inWorkspace = workspaceId() && `&workspace_id=${encodeURIComponent(workspaceId())}`
  for (let page = 0; page < MAX_KEY_PAGES; page += 1) {
    const { data } = await manage(keyPageSchema, `/keys?include_disabled=true&offset=${page * KEYS_PER_PAGE}${inWorkspace}`, 'GET')
    for (const key of data) {
      keys.set(key.hash, {
        hash: key.hash,
        disabled: key.disabled,
        limitUsd: key.limit,
        usedThisMonthUsd: key.usage_monthly,
        office: OFFICE_KEY_NAME.exec(key.name)?.[1] ?? null,
        createdAt: new Date(key.created_at),
      })
    }
    if (data.length < KEYS_PER_PAGE) return keys
  }
  throw new ServiceUnavailableError('OpenRouter lists more keys than one reading takes')
}

export async function openrouterBalanceUsd(): Promise<number> {
  const { data } = await manage(creditsSchema, '/credits', 'GET')
  return data.total_credits - data.total_usage
}
