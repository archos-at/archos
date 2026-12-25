import type { FC, ReactNode } from 'react'
import { Chip } from '@/components/ui/chip'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { planDocumentLabel, sanitizePlanDocuments, type PlanDocument } from '@/lib/runs/plan-documents'
import { modernizePlan } from '@/lib/runs/plan-vocabulary'

const PLAN_GENRES = [
  'inspection_report',
  'file_note',
  'comparison',
  'checklist',
  'report',
] as const
type PlanGenre = (typeof PLAN_GENRES)[number]
const PLAN_DEPTHS = ['quick_check', 'expert_report'] as const
type PlanDepth = (typeof PLAN_DEPTHS)[number]

export interface PlanShape {
  title: string
  sections: string[]
  genre: PlanGenre
  depth: PlanDepth
  basis: string[]
  excluded: string[]
  documents: PlanDocument[]
}

const PLAN_FENCE_RE = /```plan_json\s*\n([\s\S]*?)\n```/

export function parsePlanFence(content: string): PlanShape | null {
  const match = PLAN_FENCE_RE.exec(content)
  if (!match?.[1]) return null
  try {
    const raw = modernizePlan(JSON.parse(match[1])) as Record<string, unknown>
    const sections = Array.isArray(raw.sections)
      ? raw.sections.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : []
    if (typeof raw.title !== 'string' || sections.length === 0) return null
    const genre = (PLAN_GENRES as readonly string[]).includes(String(raw.genre))
      ? (raw.genre as PlanGenre)
      : 'report'
    const depth = (PLAN_DEPTHS as readonly string[]).includes(String(raw.depth))
      ? (raw.depth as PlanDepth)
      : 'expert_report'
    const names = (value: unknown): string[] =>
      Array.isArray(value)
        ? value.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : []
    const documents = sanitizePlanDocuments({ basis: raw.documents })?.basis ?? []
    return {
      title: raw.title,
      sections,
      genre,
      depth,
      basis: names(raw.basis),
      excluded: names(raw.excluded),
      documents: documents,
    }
  } catch {
    return null
  }
}

export const stripPlanFence = (content: string): string => content.replace(PLAN_FENCE_RE, '').trim()

export function planFromReply(original: PlanShape, reply: string | undefined): PlanShape {
  const match = /^\s*approve\s+(\{[\s\S]*\})\s*$/i.exec(reply ?? '')
  if (!match?.[1]) return original
  let edits: Record<string, unknown>
  try {
    edits = modernizePlan(JSON.parse(match[1])) as Record<string, unknown>
  } catch {
    return original
  }
  const strings = (value: unknown): string[] | undefined =>
    Array.isArray(value) && value.every((item) => typeof item === 'string') ? (value as string[]) : undefined
  const sections = strings(edits.sections)
  return {
    ...original,
    ...(sections && sections.length > 0 ? { sections } : {}),
    ...((PLAN_GENRES as readonly unknown[]).includes(edits.genre) ? { genre: edits.genre as PlanGenre } : {}),
    ...((PLAN_DEPTHS as readonly unknown[]).includes(edits.depth) ? { depth: edits.depth as PlanDepth } : {}),
    ...(strings(edits.basis) ? { basis: strings(edits.basis)! } : {}),
    ...(strings(edits.excluded) ? { excluded: strings(edits.excluded)! } : {}),
  }
}

export const PlanChecklist: FC<{ plan: PlanShape }> = ({ plan }) => {
  const t = useTranslations(chatCopy)
  const labelOf = (name: string): string => {
    const key = name.trim().toLocaleLowerCase()
    const doc = plan.documents.find((row) => row.name.trim().toLocaleLowerCase() === key)
    return doc ? planDocumentLabel(doc) : name
  }

  return (
    <div className="flex flex-col gap-3" data-testid="plan-checklist">
      <Group label={t('agentPrompt.plan.points')}>
        <ul className="flex flex-col gap-1" aria-label={t('agentPrompt.plan.points')}>
          {plan.sections.map((section, index) => (
            <li key={index} className="text-sm" data-testid="plan-point">
              {section}
            </li>
          ))}
        </ul>
      </Group>
      <Group label={t('agentPrompt.plan.genre')}>
        <Chip size="md" className="self-start" data-testid="plan-genre">
          {t(`agentPrompt.plan.genres.${plan.genre}`)}
        </Chip>
      </Group>
      <Group label={t('agentPrompt.plan.depth')}>
        <Chip size="md" className="self-start" data-testid="plan-depth">
          {t(`agentPrompt.plan.depths.${plan.depth}`)}
        </Chip>
      </Group>
      {(plan.basis.length > 0 || plan.excluded.length > 0) && (
        <Group label={t('agentPrompt.plan.documents.label')}>
          <NamedRow
            label={t('agentPrompt.plan.documents.basis')}
            names={plan.basis}
            labelOf={labelOf}
            variant="default"
            testId="plan-basis"
          />
          <NamedRow
            label={t('agentPrompt.plan.documents.excluded')}
            names={plan.excluded}
            labelOf={labelOf}
            variant="destructive"
            testId="plan-excluded"
          />
        </Group>
      )}
    </div>
  )
}

const Group: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className="flex flex-col gap-1.5">
    <span className="text-muted-foreground text-xs font-medium">{label}</span>
    {children}
  </div>
)

const NamedRow: FC<{
  label: string
  names: readonly string[]
  labelOf: (name: string) => string
  variant: 'default' | 'destructive'
  testId: string
}> = ({ label, names, labelOf, variant, testId }) => {
  if (names.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={testId}>
      <span className="text-muted-foreground text-xs">{label}</span>
      {names.map((name) => (
        <Chip key={name} size="sm" variant={variant} title={name}>
          {labelOf(name)}
        </Chip>
      ))}
    </div>
  )
}
