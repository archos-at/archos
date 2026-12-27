'use client'

import type { JSX, ReactNode } from 'react'
import { ChevronRight, ClipboardCheck, ListTree, MessageSquare, Table2, type LucideIcon } from 'lucide-react'
import { InspectorGroup } from '@/components/ui/inspector-group'
import { Item, ItemActions, ItemContent, ItemTitle } from '@/components/ui/item'
import { ModelMarksBcf } from './model-marks-bcf'
import type { ModelTool, ModelViewController } from './use-model-view-controller'

export function ModelDetailsRows({
  model,
  onOpen,
  className,
}: {
  model: ModelViewController
  onOpen: (tool: ModelTool) => void
  className?: string
}): JSX.Element | null {
  const { marks, modelId, projectId, t } = model
  if (!modelId) return null
  const openMarks = marks.counts.open
  return (
    <InspectorGroup className={className} data-testid="model-details-rows">
      <ToolRow icon={ListTree} label={t('details.structure')} data-attr="model-details-structure" onClick={() => onOpen('structure')} />
      <ToolRow icon={Table2} label={t('details.tables')} data-attr="model-details-tables" onClick={() => onOpen('tables')} />
      {projectId && (
        <ToolRow icon={ClipboardCheck} label={t('details.check')} data-attr="model-details-check" onClick={() => onOpen('check')} />
      )}
      {marks.available && marks.marks.length > 0 && (
        <ToolRow
          icon={MessageSquare}
          label={t('marks.title')}
          meta={openMarks > 0 ? t('marks.openCount', { count: openMarks }) : undefined}
          data-attr="model-details-marks"
          onClick={() => onOpen('marks')}
        />
      )}
      <BcfRow model={model} />
    </InspectorGroup>
  )
}

function ToolRow({
  icon: Icon,
  label,
  meta,
  'data-attr': attr,
  onClick,
}: {
  icon: LucideIcon
  label: string
  meta?: ReactNode
  'data-attr': string
  onClick: () => void
}): JSX.Element {
  return (
    <Item asChild className="w-full gap-2.5 px-3 py-2 text-left">
      <button type="button" data-attr={attr} data-testid={attr} onClick={onClick}>
        <Icon className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
        <ItemContent>
          <ItemTitle className="text-name">{label}</ItemTitle>
        </ItemContent>
        <ItemActions className="text-muted-foreground gap-1 text-xs">
          {meta}
          <ChevronRight className="size-3.5" aria-hidden />
        </ItemActions>
      </button>
    </Item>
  )
}

function BcfRow({ model }: { model: ModelViewController }): JSX.Element | null {
  const { marks, t } = model
  if (!marks.documentId || (marks.marks.length === 0 && !marks.review.canAnnotate)) return null
  return (
    <Item className="gap-2.5 px-3 py-1 hover:bg-transparent" data-testid="model-details-bcf">
      <ItemContent>
        <ItemTitle className="text-name whitespace-normal">{t('details.bcf')}</ItemTitle>
      </ItemContent>
      <ItemActions>
        <ModelMarksBcf marks={marks} />
      </ItemActions>
    </Item>
  )
}
