import type { DraftMention } from '@/lib/mentions/mention-text'
import type { ComposerExcerpt, ComposerPrefill, ComposerSubject } from '../types'
import { joinTexts } from '../join-texts'
import type { MessagesGet, MessagesSet, MessagesSlice } from './messages-slice-types'

export const createComposerActions = (
  set: MessagesSet,
  get: MessagesGet,
  pageSide: () => string | null | undefined
): Pick<
  MessagesSlice,
  | 'setComposerPrefill'
  | 'replaceComposerText'
  | 'askThroughComposer'
  | 'setComposerSubject'
  | 'setComposerTemporary'
  | 'setComposerExcerpt'
  | 'consumeComposerPrefill'
  | 'setChatSendFn'
  | 'setComposerDraft'
  | 'getComposerDraft'
  | 'setComposerMentions'
  | 'returnToComposer'
  | 'clearComposerDraft'
> => {
  return {
    setComposerPrefill: (text: string, mentions?: DraftMention[], subject?: ComposerSubject) => {
      const prefill: ComposerPrefill =
        mentions && mentions.length > 0 ? { text, mentions, subject } : { text, subject }
      set(
        {
          composerPrefill: prefill,
          ...(subject !== undefined ? { composerSubject: subject ?? null, composerSubjectSide: pageSide() } : {}),
        },
        false,
        'setComposerPrefill'
      )
    },

    replaceComposerText: (text: string, mentions?: DraftMention[]) => {
      set({ composerPrefill: { text, mentions, replace: true } }, false, 'replaceComposerText')
    },

    askThroughComposer: (text: string, files: readonly File[] = []) => {
      const prefill = { text, send: true, ...(files.length > 0 ? { aboutFiles: true } : {}) }
      set({ composerPrefill: prefill, ...(files.length > 0 ? { filesToAttach: files } : {}) }, false, 'askThroughComposer')
    },

    setComposerSubject: (subject: ComposerSubject | null) => {
      set({ composerSubject: subject, composerSubjectSide: pageSide() }, false, 'setComposerSubject')
    },

    setComposerTemporary: (temporary: boolean) => {
      if (get().composerTemporary === temporary) return
      set({ composerTemporary: temporary }, false, 'setComposerTemporary')
    },

    setComposerExcerpt: (excerpt: ComposerExcerpt | null) => {
      set({ composerExcerpt: excerpt }, false, 'setComposerExcerpt')
    },

    consumeComposerPrefill: () => {
      const { composerPrefill } = get()
      if (composerPrefill === null) return null
      set({ composerPrefill: null }, false, 'consumeComposerPrefill')
      return composerPrefill
    },

    setChatSendFn: (fn) => {
      set({ chatSendFn: fn }, false, 'setChatSendFn')
    },

    setComposerDraft: (conversationId: string, text: string) => {
      const { composerDrafts } = get()
      const current = composerDrafts[conversationId]

      if (text === '') {
        if (current === undefined) return
        const next = { ...composerDrafts }
        delete next[conversationId]
        set({ composerDrafts: next }, false, 'setComposerDraft:clear')
        return
      }

      if (current === text) return
      set(
        { composerDrafts: { ...composerDrafts, [conversationId]: text } },
        false,
        'setComposerDraft'
      )
    },

    getComposerDraft: (conversationId: string) => {
      return get().composerDrafts[conversationId] ?? ''
    },

    setComposerMentions: (conversationId: string, mentions: DraftMention[]) => {
      const { [conversationId]: current, ...others } = get().composerMentions
      if (mentions.length === 0 && current === undefined) return
      const composerMentions = mentions.length > 0 ? { ...others, [conversationId]: mentions } : others
      set({ composerMentions }, false, 'setComposerMentions')
    },

    returnToComposer: (conversationId, text, asked) => {
      const { getComposerDraft, setComposerDraft, composerMentions, currentConversation } = get()
      const both = joinTexts(text, getComposerDraft(conversationId))
      setComposerDraft(conversationId, both)
      if (currentConversation?.id !== conversationId) return
      const prefill = { text: both, mentions: composerMentions[conversationId], replace: true, returnedTo: conversationId, ...asked }
      set({ composerPrefill: prefill }, false, 'returnToComposer')
    },

    clearComposerDraft: (conversationId: string) => {
      const { [conversationId]: draft, ...composerDrafts } = get().composerDrafts
      const { [conversationId]: mentions, ...composerMentions } = get().composerMentions
      if (draft === undefined && mentions === undefined) return
      set({ composerDrafts, composerMentions }, false, 'clearComposerDraft')
    },
  }
}
