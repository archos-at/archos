import type { FC } from 'react'
import { CircleAlert, CircleCheck, CircleMinus } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { Spinner } from '@/components/ui/spinner'
import type { Translator } from '@/i18n'
import { cn } from '@/lib/utils'
import type { Subagent, SubagentStatus } from '../../lib/subagents'

const GLYPHS = { ok: CircleCheck, error: CircleAlert, ended: CircleMinus } as const

/** Subagents of turns stored before, which were named by their role. */
const ROLES: Readonly<Record<string, string>> = {
  deep_researcher: 'deepResearcher',
  'planner-agent': 'planner',
  'researcher-agent': 'researcher',
  'writer-agent': 'writer',
  'source-router-agent': 'sourceRouter',
  'general-purpose': 'generalPurpose',
}

export const subagentName = ({ name }: Pick<Subagent, 'name'>, t: Translator): string =>
  ROLES[name] ? t(`thinking.subagents.name.${ROLES[name]}`) : name

const Mark: FC<{ status: SubagentStatus }> = ({ status }) => {
  if (status === 'running') return <Spinner size="sm" aria-hidden="true" className="text-muted-foreground" />
  const Icon = GLYPHS[status]
  return (
    <Icon
      aria-hidden
      strokeWidth={1.8}
      className={cn('size-4', status === 'error' ? 'text-error' : 'text-muted-foreground')}
    />
  )
}

export const SubagentGlyph: FC<{ status: SubagentStatus }> = ({ status }) => (
  <span className="relative flex h-4 w-5 shrink-0 justify-center">
    <GlyphSwap name={status}>
      <Mark status={status} />
    </GlyphSwap>
  </span>
)
