import { type FC, memo } from 'react'
import { AgentPrompt, AgentResponse, AskedQuestions, ErrorBanner, MessageFiles, UserMessage } from '@/features/chat'
import { ConnectorCallLine } from '@/features/chat/open-approval'
import type { ChatMessage } from '@/features/chat/types'
import type { MessageFile } from '@/features/chat/message-files'
import type { UserMessageAuthor } from '@/features/chat/components/UserMessage'
import type { Findings } from '@/lib/conversations/message-findings'
import { RunBlockMessage } from '@/features/runs/components/RunBlockMessage'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { SourceDeletedNote } from '@/components/projects/source-deleted-note'

interface MessageRendererProps {
  message: ChatMessage
  conversationId?: string | null
  projectId?: string | null
  onErrorDismiss?: (messageId: string) => void
  onErrorRetry?: (messageId: string) => void
  author?: UserMessageAuthor
  grouped?: boolean
  currentUserId?: string | null
  promptAddresseeName?: string | null
  previousFindings?: Findings
  files?: readonly MessageFile[]
  onAskAgain?: (message: ChatMessage) => void
}

const MessageRendererComponent: FC<MessageRendererProps> = ({
  message,
  conversationId,
  projectId,
  onErrorDismiss,
  onErrorRetry,
  author,
  grouped,
  currentUserId,
  promptAddresseeName,
  previousFindings,
  files,
  onAskAgain,
}) => {
  const tCommon = useTranslations(commonCopy)
  const messageType = message.messageType || (message.role === 'user' ? 'user' : 'assistant')

  switch (messageType) {
    case 'user':
      return (
        <UserMessage
          content={message.content}
          timestamp={message.timestamp}
          author={author}
          grouped={grouped}
          mentions={message.mentions}
          currentUserId={currentUserId}
          answerExcerpt={message.answerExcerpt?.text}
          sentAutomatically={message.sentAutomatically}
          onAskAgain={onAskAgain && !message.sentAutomatically && (!author || author.isYou) ? () => onAskAgain(message) : undefined}
          files={files && <MessageFiles files={files} conversationId={conversationId} />}
        />
      )

    case 'prompt': {
      const isAddressee = !message.promptFor || message.promptFor === currentUserId
      if (message.promptProposalId) {
        return (
          <ConnectorCallLine
            proposalId={message.promptProposalId}
            summary={message.content}
            waitsFor={isAddressee ? undefined : { name: promptAddresseeName ?? null }}
          />
        )
      }
      if (message.promptQuestions) {
        return (
          <AskedQuestions
            questions={message.promptQuestions}
            answers={message.promptResponse}
            isAddressee={isAddressee}
            addresseeName={promptAddresseeName}
          />
        )
      }
      return (
        <AgentPrompt
          content={message.content}
          options={message.promptOptions}
          isResponded={message.isPromptResponded}
          response={message.promptResponse}
          timestamp={message.timestamp}
          isAddressee={isAddressee}
          addresseeName={promptAddresseeName}
        />
      )
    }

    case 'agent_response': {
      const answer = (
        <>
          <AgentResponse
            content={message.erasedAt ? tCommon('derivedSource.erased') : message.content}
            timestamp={message.timestamp}
            answerDurationMs={message.answerDurationMs}
            cards={message.cards}
            citations={message.citations}
            conversationId={conversationId}
            cardInteractions={message.cardInteractions}
            stages={message.stages}
            answerMeta={message.answerMeta}
            findings={message.findings}
            previousFindings={previousFindings}
            answerConfidence={message.answerConfidence}
            answerConfidenceCappedReason={message.answerConfidenceCappedReason}
            answerConfidenceReason={message.answerConfidenceReason}
            confidenceCheck={message.confidenceCheck}
            answerConfidenceVersion={message.answerConfidenceVersion}
            confidencePending={message.confidencePending}
            lookupFoundNothing={message.lookupFoundNothing}
            restsOnRecords={message.restsOnRecords}
            citationsRemoved={message.citationsRemoved}
            filesNotRead={message.filesNotRead}
            readSources={message.readSources}
            researchTruncated={message.researchTruncated}
            truncationReason={message.truncationReason}
            degradedReasons={message.degradedReasons}
            skillsActivated={message.skillsActivated}
            skillsHidden={message.skillsHidden}
            messageId={message.id}
            isStreaming={message.isStreaming}
            stopped={message.stopped === true}
            interrupted={message.interrupted === true}
            failed={message.failed === true}
            routingDecision={message.routingDecision}
            retrievalLedger={message.retrievalLedger}
            quoteStamps={message.quoteStamps}
          />
          {message.sourceDeletedAt && !message.erasedAt && (
            <SourceDeletedNote at={message.sourceDeletedAt} className="mt-1 px-1" />
          )}
        </>
      )
      if (message.runLedger) {
        return (
          <RunBlockMessage
            message={message}
            projectId={projectId}
            conversationId={conversationId}
            answer={answer}
          />
        )
      }
      return answer
    }

    case 'error':
      if (!message.errorData) {
        return null
      }
      return (
        <ErrorBanner
          code={message.errorData.errorCode}
          message={message.errorData.errorMessage}
          details={message.errorData.errorDetails}
          timestamp={message.timestamp}
          onDismiss={onErrorDismiss ? () => onErrorDismiss(message.id) : undefined}
          onRetry={onErrorRetry ? () => onErrorRetry(message.id) : undefined}
        />
      )

    case 'assistant':
      return null

    default:
      return null
  }
}

const sameFiles = (a: readonly MessageFile[] = [], b: readonly MessageFile[] = []): boolean =>
  a.length === b.length && a.every((file, index) => file.fileName === b[index]?.fileName)

const areMessageRendererPropsEqual = (
  prev: MessageRendererProps,
  next: MessageRendererProps
): boolean =>
  prev.message === next.message &&
  prev.message.id === next.message.id &&
  prev.message.content === next.message.content &&
  prev.message.isStreaming === next.message.isStreaming &&
  prev.conversationId === next.conversationId &&
  prev.projectId === next.projectId &&
  prev.previousFindings === next.previousFindings &&
  sameFiles(prev.files, next.files) &&
  prev.grouped === next.grouped &&
  prev.currentUserId === next.currentUserId &&
  prev.promptAddresseeName === next.promptAddresseeName &&
  Boolean(prev.author) === Boolean(next.author) &&
  prev.author?.userId === next.author?.userId &&
  prev.author?.name === next.author?.name &&
  prev.author?.avatarUrl === next.author?.avatarUrl &&
  prev.author?.isYou === next.author?.isYou &&
  prev.onAskAgain === next.onAskAgain &&
  prev.onErrorDismiss === next.onErrorDismiss &&
  prev.onErrorRetry === next.onErrorRetry

export const MessageRenderer = memo(MessageRendererComponent, areMessageRendererPropsEqual)
MessageRenderer.displayName = 'MessageRenderer'
