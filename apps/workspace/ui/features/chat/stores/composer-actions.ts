import type { DraftMention } from '@/lib/mentions/mention-text'
import type { ComposerExcerpt, ComposerPrefill, ComposerSubject } from '../types'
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

    clearComposerDraft: (conversationId: string) => {
      const { composerDrafts } = get()
      if (!(conversationId in composerDrafts)) return
      const next = { ...composerDrafts }
      delete next[conversationId]
      set({ composerDrafts: next }, false, 'clearComposerDraft')
    },
  }
}
