import { type FC, useCallback, useId } from 'react'
import type { AnswerCard } from '@/shared/cards/schemas'
import { isDrawnCard } from '@/shared/cards/drawn-cards'
import { cardKey } from '../card-decision'
import { DrawnCard } from './drawn-card'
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

export const AnswerCardView: FC<AnswerCardViewProps> = ({
  card,
  index,
  projectId,
  messageId,
  decisionsMustPersist,
  leafId,
}) => {
  const key = leafId === undefined ? cardKey(card, index) : `${cardKey(card, index)}.${leafId}`

  if (isDrawnCard(card)) {
    return (
      <FadeIn distance={6}>
        <DrawnCard card={card} />
      </FadeIn>
    )
  }

  if (card.type === 'project_profile_patch') {
    return (
      <FadeIn distance={6}>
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
      </FadeIn>
    )
  }

  if (card.type === 'document_grid') {
    return (
      <FadeIn distance={6}>
        <DocumentAnswerCard
          title={card.title}
          query={card.query}
          documents={(card.documents ?? []) as SurfacedDocument[]}
          search={card.search ?? null}
          projectId={projectId}
        />
      </FadeIn>
    )
  }

  if (card.type === 'document_draft' && card.view) {
    return (
      <FadeIn distance={6}>
        <ViewDraftCard title={card.title} path={card.path} version={card.version} removed={card.removed} />
      </FadeIn>
    )
  }

  if (card.type === 'document_draft' && !isMarkdownDraft(card.path, card.media_type)) {
    return (
      <FadeIn distance={6}>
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
      </FadeIn>
    )
  }

  if (card.type === 'document_draft') {
    return (
      <FadeIn distance={6}>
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
      </FadeIn>
    )
  }

  if (card.type === 'page') {
    return (
      <FadeIn distance={6}>
        <PageCard said={card} />
      </FadeIn>
    )
  }

  if (card.type === 'task_created') {
    return (
      <FadeIn distance={6}>
        <TaskCreatedCard
          taskId={card.task_id}
          kind={card.kind}
          title={card.title}
          goal={card.goal}
          dueAt={card.due_at}
          conversationId={card.conversation_id}
        />
      </FadeIn>
    )
  }

  if (card.type === 'ifc_viewer') {
    return (
      <FadeIn distance={6}>
        <IfcViewerCard
          title={card.title}
          modelFile={card.model_file ?? null}
          storey={card.storey ?? null}
          note={card.note ?? null}
          highlights={cardHighlightSpecs(card.highlights ?? [])}
          projectId={projectId ?? null}
        />
      </FadeIn>
    )
  }

  if (card.type === 'ifc_schedule') {
    return (
      <FadeIn distance={6}>
        <IfcScheduleCard
          title={card.title}
          modelFile={card.model_file ?? null}
          storey={card.storey ?? null}
          note={card.note ?? null}
          projectId={projectId ?? null}
        />
      </FadeIn>
    )
  }

  if (card.type === 'ifc_element') {
    return (
      <FadeIn distance={6}>
        <IfcElementCard
          title={card.title}
          globalId={card.global_id}
          modelFile={card.model_file ?? null}
          note={card.note ?? null}
          projectId={projectId ?? null}
        />
      </FadeIn>
    )
  }

  if (card.type === 'ifc_diff') {
    return (
      <FadeIn distance={6}>
        <IfcDiffCard
          title={card.title}
          baseModelFile={card.base_model_file}
          modelFile={card.model_file ?? null}
          note={card.note ?? null}
          projectId={projectId ?? null}
        />
      </FadeIn>
    )
  }

  if (card.type === 'ifc_compliance') {
    return (
      <FadeIn distance={6}>
        <IfcComplianceCard
          title={card.title}
          modelFile={card.model_file ?? null}
          ruleIds={card.rule_ids ?? []}
          note={card.note ?? null}
          projectId={projectId ?? null}
        />
      </FadeIn>
    )
  }

  if (card.type === 'ifc_model_picker') {
    return (
      <FadeIn distance={6}>
        <IfcModelPickerCard
          title={card.title}
          note={card.note ?? null}
          projectId={projectId ?? null}
        />
      </FadeIn>
    )
  }

  if (card.type === 'file_operation_proposal') {
    return (
      <FadeIn distance={6}>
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
      </FadeIn>
    )
  }

  if (card.type === 'operation_proposal') {
    return (
      <FadeIn distance={6}>
        <OperationProposalReceipt
          proposalId={card.proposal_id}
          title={card.title}
          operation={card.operation}
          input={card.input ?? {}}
        />
      </FadeIn>
    )
  }

  if (card.type === 'look') {
    return (
      <FadeIn distance={6}>
        <LookCard document={card.document} items={card.items} />
      </FadeIn>
    )
  }

  if (card.type === 'revision_compare') {
    return (
      <FadeIn distance={6}>
        <RevisionCompareCard
          olderId={card.older_id}
          newerId={card.newer_id}
          olderName={card.older_name}
          newerName={card.newer_name}
          page={card.page}
          alignment={card.alignment}
          changes={card.changes}
          summary={card.summary}
        />
      </FadeIn>
    )
  }

  if (card.type === 'canvas_activity') {
    return (
      <FadeIn distance={6}>
        <CanvasActivityCard
          document={card.document}
          items={card.items}
          messageId={messageId}
          cardKey={key}
          decisionsMustPersist={decisionsMustPersist}
        />
      </FadeIn>
    )
  }

  if (card.type === 'memory_proposal') {
    return (
      <FadeIn distance={6}>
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
      </FadeIn>
    )
  }

  return null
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
