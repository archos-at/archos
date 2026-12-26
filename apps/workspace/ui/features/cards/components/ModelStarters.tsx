'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import {
  AppWindow,
  Box,
  BrickWall,
  ClipboardCheck,
  DoorOpen,
  Layers,
  ListOrdered,
  MessageSquare,
  MousePointer2,
  PaintBucket,
  SquareDashed,
  Stamp,
  Table2,
  TextSearch,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { CAD_PLACES } from '@/components/shell/cad-places'
import { DOORWAY_PATH, useCopyStanding, useElementWords, useOpenModel, usePlaceName } from '@/features/cad'
import { useLastChat } from '@/features/chat/last-chat'
import { useChatStore } from '@/features/chat/store'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { FiledModel } from '@/lib/cad/states/state-wire'
import type { CadModelView } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useTaskOfProgram } from '../hooks/use-task-of-program'
import { OpenModelMarks } from './OpenModelMarks'
import { questionsFor, selectedType, type ModelQuestion } from '../lib/model-questions'

const ICONS: Readonly<Record<ModelQuestion, LucideIcon>> = {
  wall: BrickWall,
  door: DoorOpen,
  window: AppWindow,
  zone: SquareDashed,
  selection: MousePointer2,
  summary: TextSearch,
  show: PaintBucket,
  check: ClipboardCheck,
  change: ListOrdered,
  overview: Layers,
  lists: Table2,
  stamps: Stamp,
}

const FILED_ICONS = { overview: Layers, rooms: SquareDashed } as const

export function ModelStart({ projectId, filed, children }: { projectId?: string; filed?: FiledModel | null; children?: ReactNode }): JSX.Element {
  const open = useOpenModel()
  const model = open?.model ?? null
  const isAwaited = !model && open?.inside === true && open.stillLooking
  useTaskOfProgram(open?.inside ? model : null)
  return (
    <div className="flex flex-col gap-4">
      {!model && filed && projectId && !open?.inside && (
        <div className={open?.stillLooking ? 'invisible' : undefined}>
          <FiledModelStarters projectId={projectId} model={filed} />
        </div>
      )}
      {!model && !isAwaited && children}
      {(model || isAwaited) && (
        <div className={cn('flex flex-col gap-4', isAwaited && 'invisible')} data-testid="model-start-place">
          <ModelStarters model={model} />
          {model?.linkedProjectId && <OpenModelMarks projectId={model.linkedProjectId} />}
          <Elsewhere />
        </div>
      )}
    </div>
  )
}

const TILE = cn(
  'bg-sheet hover:bg-sheet-hover rounded-surface flex min-h-24 min-w-0 flex-col items-center justify-center gap-2 px-2 py-3 text-center shadow-sm',
  FOCUS_RING_INSET
)

const TileFace = ({ icon: Icon, children }: { icon: LucideIcon; children: string }): JSX.Element => (
  <>
    <Icon className="text-brand size-6 shrink-0" strokeWidth={1.75} aria-hidden />
    <span className="text-xs font-medium text-balance hyphens-auto">{children}</span>
  </>
)

function QuestionTile({ icon, short, question }: { icon: LucideIcon; short: string; question: string }): JSX.Element {
  const sendOrPrefill = useChatStore((state) => state.sendOrPrefill)
  return (
    <button type="button" title={question} onClick={() => sendOrPrefill(question)} data-attr="cad-model-starter-ask" className={TILE}>
      <TileFace icon={icon}>{short}</TileFace>
    </button>
  )
}

interface FiledModelStartersProps {
  projectId: string
  model: FiledModel
  isNamedAbove?: boolean
}

/** What the copy of a model in the project answers, and how old it is. */
export function FiledModelStarters({ projectId, model, isNamedAbove = false }: FiledModelStartersProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const { name, documentId } = model
  const { version, stopped } = useCopyStanding()(model.standing)
  return (
    <div role="group" aria-label={t('starters.filed.label')} className="flex flex-col gap-2.5" data-testid="filed-model-starters">
      <p className="text-muted-foreground text-center text-sm [overflow-wrap:anywhere]">
        {!isNamedAbove && (
          <>
            <span className="block text-xs">{t('starters.filed.inProject')}</span>
            <span className="text-foreground font-medium">{name}</span>
          </>
        )}
        <span className="block text-xs">{version}</span>
        {stopped && <span className="block text-xs">{stopped}</span>}
      </p>
      <div className={cn('grid gap-2', isNamedAbove ? 'grid-cols-2' : 'grid-cols-3')}>
        {!isNamedAbove && (
          <Link href={documentFilesHref(projectId, documentId)} className={TILE} data-attr="cad-filed-model-view">
            <TileFace icon={Box}>{t('starters.filed.look')}</TileFace>
          </Link>
        )}
        {(['overview', 'rooms'] as const).map((kind) => (
          <QuestionTile key={kind} icon={FILED_ICONS[kind]} short={t(`starters.filed.short.${kind}`)} question={t(`starters.filed.questions.${kind}`, { model: name })} />
        ))}
      </div>
      <p className="text-muted-foreground text-center text-xs text-balance">{t(isNamedAbove ? 'starters.filed.answers' : 'starters.filed.changing')}</p>
    </div>
  )
}

/** First questions about the open model and what is selected in it; one press asks. Null while the model is looked for. */
export function ModelStarters({
  model,
}: {
  model: Pick<CadModelView, 'projectName' | 'selection'> | null
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const inside = useOpenModel()?.inside ?? false
  const selection = model?.selection ?? null
  const count = selection?.count ?? 0
  const name = model?.projectName || t('connect.untitled')
  return (
    <div
      role="group"
      aria-label={t('starters.label')}
      className="flex flex-col gap-2.5"
      data-testid="model-starters"
    >
      <p className="text-muted-foreground text-center text-sm [overflow-wrap:anywhere]">
        {!inside && <span className="block text-xs">{t('starters.openInProgram')}</span>}
        {model ? <span className="text-foreground font-medium">{name}</span> : <span className="visible">{t('station.states.loading')}</span>}
        {count > 0 && (
          <span className="block">
            {t('starters.selected', { elements: words.count(selectedType(selection), count) })}
          </span>
        )}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {questionsFor(selection).map((kind) => (
          <QuestionTile key={kind} icon={ICONS[kind]} short={t(`starters.short.${kind}`)} question={t(`starters.questions.${kind}`, { model: name })} />
        ))}
      </div>
      <p className="text-muted-foreground text-center text-xs text-balance">{t('starters.onlyWithYou')}</p>
    </div>
  )
}

/** The way back to what the person did last, and out of a project that is not the model's. */
function Elsewhere(): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const open = useOpenModel()
  const projectId = open?.projectId ?? null
  const last = useLastChat(projectId)
  return (
    <div className="flex flex-wrap justify-center gap-x-1 gap-y-1">
      {last && projectId && (
        <Button asChild variant="ghost" size="sm" className={cn('max-w-full', !last.isConfirmed && 'invisible')} data-attr="cad-last-chat">
          <Link href={`/app/projects/${encodeURIComponent(projectId)}/chat?session=${encodeURIComponent(last.chat.id)}`}>
            <MessageSquare aria-hidden />
            <span className="truncate">{t('starters.lastChat', { title: last.chat.title })}</span>
          </Link>
        </Button>
      )}
      {open?.inside && open.model?.linkedProjectId && (
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground" data-attr="cad-model-copying-place">
          <Link href={CAD_PLACES.ownCopying.path}>{nameOf('ownCopying')}</Link>
        </Button>
      )}
      {open?.inside && (
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground" data-attr="cad-other-project">
          <Link href={`${DOORWAY_PATH}?relink=1`}>{t('starters.otherProject')}</Link>
        </Button>
      )}
    </div>
  )
}
