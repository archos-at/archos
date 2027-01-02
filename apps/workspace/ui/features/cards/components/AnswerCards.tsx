import { type FC, type ReactElement, useCallback, useId } from 'react'
import type { AnswerCard } from '@/shared/cards/schemas'
import { isDrawnCard } from '@/shared/cards/drawn-cards'
import { cardKey } from '../card-decision'
import { DrawnCard } from './drawn-card'
import { StoredDrawingCard } from './StoredDrawingCard'
import { ProjectProfilePatchCard } from './ProjectProfilePatchCard'
import { MemoryProposalCard } from './MemoryProposalCard'
import { OperationProposalGroup } from './OperationProposalGroup'
import { APPLY_MANY_LIMIT } from '@/lib/proposals/apply-many-wire'
import { hasOwnReceipt, OperationProposalReceipt } from './operation-receipts'
import { FileOperationProposalCard } from './FileOperationProposalCard'
import { CanvasActivityCard } from './CanvasActivityCard'
import { looksAtNothing } from '@/shared/cards/look'
import { LookCard } from './LookCard'
import { RevisionCompareCard } from './RevisionCompareCard'
import { DocumentAnswerCard } from './DocumentAnswerCard'
import { DocumentDraftCard } from './DocumentDraftCard'
import { FileDraftCard } from './FileDraftCard'
import { ViewDraftCard } from './ViewDraftCard'
import { PageCard } from './PageCard'
import { PageCardList } from './PageCardList'
import type { SaidPage } from './page-card-parts'
import { isMarkdownDraft } from '@/lib/conversations/draft-media'
import { TaskCreatedCard } from './TaskCreatedCard'
import { IfcViewerCard } from './IfcViewerCard'
import { IfcModelPickerCard } from './IfcModelPickerCard'
import { cardHighlightSpecs } from '@/features/bim/lib/card-highlights'
import {
  IfcComplianceCard,
  IfcDiffCard,
  IfcElementCard,
  IfcScheduleCard,
} from './IfcDataCards'
import type { SurfacedDocument } from '@/features/documents/hooks/use-surfaced-documents'
import { FadeIn } from '@/components/motion'
import { A2uiCard } from '@/features/a2ui/A2uiCard'

interface AnswerCardsProps {
  cards: (AnswerCard | undefined)[]
  projectId?: string | null
  messageId?: string
  indices?: readonly number[]
  decisionsMustPersist?: boolean
}

interface AnswerCardItemProps {
  card: AnswerCard
  index: number
  projectId?: string | null
  messageId?: string
  decisionsMustPersist?: boolean
}

interface AnswerCardViewProps extends AnswerCardItemProps {
  leafId?: string
}

function cardContent({ card, index, projectId, messageId, decisionsMustPersist, leafId }: AnswerCardViewProps): ReactElement | null {
  const key = leafId === undefined ? cardKey(card, index) : `${cardKey(card, index)}.${leafId}`

  if (isDrawnCard(card)) {
    return <DrawnCard card={card} />
  }

  if (card.type === 'stored_drawing') {
    return <StoredDrawingCard drawing={card.drawing} />
  }

  if (card.type === 'project_profile_patch') {
    return (
      <ProjectProfilePatchCard
        title={card.title || ''}
        rationale={card.rationale || ''}
        patch={card.patch || []}
        projectId={projectId}
        proposalId={card.proposal_id}
        messageId={messageId}
        cardKey={key}
        decisionsMustPersist={decisionsMustPersist}
      />
    )
  }

  if (card.type === 'document_grid') {
    return (
      <DocumentAnswerCard
        title={card.title}
        documents={(card.documents ?? []) as SurfacedDocument[]}
        search={card.search ?? null}
        projectId={projectId}
        messageId={messageId}
      />
    )
  }

  if (card.type === 'document_draft' && card.view) {
    return <ViewDraftCard title={card.title} path={card.path} version={card.version} removed={card.removed} />
  }

  if (card.type === 'document_draft' && !isMarkdownDraft(card.path, card.media_type)) {
    return (
      <FileDraftCard
        title={card.title}
        path={card.path}
        bytes={card.bytes}
        version={card.version}
        documentId={card.document_id}
        versionId={card.version_id}
        versionState={card.version_state}
        filedDraftVersion={card.filed_draft_version}
        derivedFromDocumentId={card.derived_from_document_id}
        derivedFromName={card.derived_from_name}
        removed={card.removed}
        messageId={messageId}
        cardKey={key}
        decisionsMustPersist={decisionsMustPersist}
      />
    )
  }

  if (card.type === 'document_draft') {
    return (
      <DocumentDraftCard
        title={card.title}
        path={card.path}
        bytes={card.bytes}
        version={card.version}
        documentId={card.document_id}
        versionId={card.version_id}
        versionState={card.version_state}
        filedDraftVersion={card.filed_draft_version}
        removed={card.removed}
        messageId={messageId}
        cardKey={key}
        decisionsMustPersist={decisionsMustPersist}
      />
    )
  }

  if (card.type === 'page') {
    return <PageCard said={card} />
  }

  if (card.type === 'task_created') {
    return (
      <TaskCreatedCard
        taskId={card.task_id}
        kind={card.kind}
        title={card.title}
        goal={card.goal}
        dueAt={card.due_at}
      />
    )
  }

  if (card.type === 'ifc_viewer') {
    return (
      <IfcViewerCard
        title={card.title}
        modelFile={card.model_file ?? null}
        storey={card.storey ?? null}
        note={card.note ?? null}
        highlights={cardHighlightSpecs(card.highlights ?? [])}
        projectId={projectId ?? null}
      />
    )
  }

  if (card.type === 'ifc_schedule') {
    return (
      <IfcScheduleCard
        title={card.title}
        modelFile={card.model_file ?? null}
        storey={card.storey ?? null}
        note={card.note ?? null}
        projectId={projectId ?? null}
      />
    )
  }

  if (card.type === 'ifc_element') {
    return (
      <IfcElementCard
        title={card.title}
        globalId={card.global_id}
        modelFile={card.model_file ?? null}
        note={card.note ?? null}
        projectId={projectId ?? null}
      />
    )
  }

  if (card.type === 'ifc_diff') {
    return (
      <IfcDiffCard
        title={card.title}
        baseModelFile={card.base_model_file}
        modelFile={card.model_file ?? null}
        note={card.note ?? null}
        projectId={projectId ?? null}
      />
    )
  }

  if (card.type === 'ifc_compliance') {
    return (
      <IfcComplianceCard
        title={card.title}
        modelFile={card.model_file ?? null}
        ruleIds={card.rule_ids ?? []}
        note={card.note ?? null}
        projectId={projectId ?? null}
      />
    )
  }

  if (card.type === 'ifc_model_picker') {
    return (
      <IfcModelPickerCard
        title={card.title}
        note={card.note ?? null}
        projectId={projectId ?? null}
      />
    )
  }

  if (card.type === 'file_operation_proposal') {
    return (
      <FileOperationProposalCard
        title={card.title}
        operation={card.operation}
        operations={card.operations}
        note={card.note}
        proposalId={card.proposal_id}
        messageId={messageId}
        cardKey={key}
        decisionsMustPersist={decisionsMustPersist}
      />
    )
  }

  if (card.type === 'operation_proposal') {
    return (
      <OperationProposalReceipt
        proposalId={card.proposal_id}
        title={card.title}
        operation={card.operation}
        input={card.input ?? {}}
      />
    )
  }

  if (card.type === 'look') {
    return <LookCard document={card.document} items={card.items} counts={card.counts} />
  }

  if (card.type === 'revision_compare') {
    return (
      <RevisionCompareCard
        olderId={card.older_id}
        newerId={card.newer_id}
        olderName={card.older_name}
        newerName={card.newer_name}
        page={card.page}
        changes={card.changes}
        summary={card.summary}
      />
    )
  }

  if (card.type === 'canvas_activity') {
    return (
      <CanvasActivityCard
        document={card.document}
        items={card.items}
        messageId={messageId}
        cardKey={key}
        decisionsMustPersist={decisionsMustPersist}
      />
    )
  }

  if (card.type === 'memory_proposal') {
    return (
      <MemoryProposalCard
        title={card.title}
        content={card.content}
        kind={card.kind}
        confidence={card.confidence}
        topic={card.topic}
        supersedes={card.supersedes}
        proposalId={card.proposal_id}
        messageId={messageId}
        cardKey={key}
        decisionsMustPersist={decisionsMustPersist}
      />
    )
  }

  return null
}

export const AnswerCardView: FC<AnswerCardViewProps> = (props) => {
  const content = cardContent(props)
  return content && <FadeIn distance={6}>{content}</FadeIn>
}

export const AnswerCardItem: FC<AnswerCardItemProps> = ({ card, index, projectId, messageId, decisionsMustPersist }) => {
  const fallbackId = useId()
  const isSurface = card.type === 'surface'
  const render = useCallback(
    (leaf: AnswerCard, leafId: string) => (
      <AnswerCardView
        card={leaf}
        index={index}
        projectId={projectId}
        messageId={messageId}
        decisionsMustPersist={decisionsMustPersist}
        leafId={isSurface ? leafId : undefined}
      />
    ),
    [index, projectId, messageId, decisionsMustPersist, isSurface]
  )
  return <A2uiCard card={card} surfaceKey={`${messageId ?? fallbackId}:${index}`} render={render} />
}

export const AnswerCards: FC<AnswerCardsProps> = ({
  cards,
  projectId,
  messageId,
  indices,
  decisionsMustPersist,
}) => {
  const positions = (indices ?? cards.map((_, index) => index)).filter((index) => !looksAtNothing(cards[index]))
  if (positions.length === 0) {
    return null
  }

  const item = (index: number) => {
    const card = cards[index]
    if (!card) return null
    return (
      <AnswerCardItem
        key={cardKey(card, index)}
        card={card}
        index={index}
        projectId={projectId}
        messageId={messageId}
        decisionsMustPersist={decisionsMustPersist}
      />
    )
  }

  const pages = manyPages(cards, positions)
  const others = pages.length > 0 ? positions.filter((index) => cards[index]?.type !== 'page') : positions

  return (
    <div className="flex w-full flex-col gap-3">
      {pages.length > 0 && (
        <FadeIn distance={6}>
          <PageCardList pages={pages} />
        </FadeIn>
      )}
      {groupProposals(cards, others).map((group) =>
        group.length > 1 ? (
          <OperationProposalGroup key={`proposals:${group.join(',')}`} count={group.length}>
            {group.map(item)}
          </OperationProposalGroup>
        ) : (
          item(group[0])
        )
      )}
    </div>
  )
}

const PAGES_LISTED_FROM = 3

function manyPages(cards: readonly (AnswerCard | undefined)[], positions: readonly number[]): SaidPage[] {
  const pages = positions.flatMap((index) => {
    const card = cards[index]
    return card?.type === 'page' ? [card] : []
  })
  return pages.length >= PAGES_LISTED_FROM ? pages : []
}

function isGroupedProposal(card: AnswerCard | undefined): boolean {
  return card?.type === 'operation_proposal' && !hasOwnReceipt(card.operation, card.input ?? {})
}

export function groupProposals(cards: readonly (AnswerCard | undefined)[], positions: readonly number[]): number[][] {
  const groups: number[][] = []
  for (const index of positions) {
    const last = groups.at(-1)
    const joins = last && last.length < APPLY_MANY_LIMIT && isGroupedProposal(cards[last[last.length - 1]])
    if (last && joins && isGroupedProposal(cards[index])) last.push(index)
    else groups.push([index])
  }
  return groups
}
