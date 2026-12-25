import type { ReactNode } from 'react'
import { AtSign, Eye, type LucideIcon } from 'lucide-react'
import type { Translator } from '@/i18n/translate'
import type { TurnActor } from '@/shared/collaboration/thread-sharing'

interface ComposerHintInput {
  canCollaborate: boolean
  isViewerInSharedThread: boolean
  cannotChatInProject: boolean
  otherPersonsTurn: TurnActor | null
  taggedHumans: readonly { display: string }[]
  agentTagged: boolean
  threadAwaitsHuman: boolean
  activeMentionCount: number
  tCollab: Translator
  tChat: Translator
}

function Hint({ testId, icon: Icon, children }: { testId: string; icon?: LucideIcon; children: ReactNode }) {
  return (
    <p
      data-testid={testId}
      className="text-muted-foreground mt-2 flex items-start gap-1.5 text-xs leading-relaxed"
      role="note"
    >
      {Icon && <Icon className="mt-0.5 size-3 shrink-0 opacity-70" aria-hidden="true" />}
      <span>{children}</span>
    </p>
  )
}

export function renderComposerHint({
  canCollaborate,
  isViewerInSharedThread,
  cannotChatInProject,
  otherPersonsTurn,
  taggedHumans,
  agentTagged,
  threadAwaitsHuman,
  activeMentionCount,
  tCollab,
  tChat,
}: ComposerHintInput): ReactNode {
  if (canCollaborate && isViewerInSharedThread) {
    return (
      <Hint testId="composer-viewer-hint" icon={Eye}>
        {tCollab('thread.viewerNotice')}
      </Hint>
    )
  }
  if (cannotChatInProject) {
    return (
      <Hint testId="composer-project-chat-hint" icon={Eye}>
        {tChat('composer.noProjectChatPermission')}
      </Hint>
    )
  }
  if (canCollaborate && otherPersonsTurn) {
    return (
      <Hint testId="composer-busy-hint">
        {otherPersonsTurn.name === null
          ? tCollab('thread.composerBusyUnnamed')
          : tCollab('thread.composerBusy', { name: otherPersonsTurn.name })}
      </Hint>
    )
  }
  if (taggedHumans.length > 0 && !agentTagged) {
    return (
      <Hint testId="composer-mention-hint" icon={AtSign}>
        {/* German inflects the verb, so joining names into the singular
            string produced "Anna Berger, Tobias Kern WIRD gefragt" — wrong
            grammar in the primary product language. This i18n layer has no
            plural rules, hence two keys. */}
        {taggedHumans.length === 1
          ? tCollab('mentions.composerHint', { name: taggedHumans[0]!.display })
          : tCollab('mentions.composerHintMany', {
              names: taggedHumans.map((mention) => mention.display).join(', '),
            })}
      </Hint>
    )
  }
  if (canCollaborate && threadAwaitsHuman && activeMentionCount === 0) {
    return <Hint testId="composer-agent-hint">{tCollab('mentions.addressee.agentHint')}</Hint>
  }
  return null
}
