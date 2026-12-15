import type { DraftMention } from '@/lib/mentions/mention-text'
import { sideOfThisPage } from '@/components/shell/rail-mode'
import type { ComposerExcerpt, ComposerPrefill, ComposerSubject } from '../types'
import type { MessagesGet, MessagesSet, MessagesSlice } from './messages-slice-types'

export const subjectOnSide = (
  subject: ComposerSubject | null,
  side: string | null | undefined
): Pick<MessagesSlice, 'composerSubject' | 'composerSubjectSide'> => ({ composerSubject: subject, composerSubjectSide: side })

export const composerSubjectFor = (
  state: Pick<MessagesSlice, 'composerSubject' | 'composerSubjectSide'>,
  side: string | null
): ComposerSubject | null =>
  state.composerSubjectSide === undefined || state.composerSubjectSide === side ? state.composerSubject : null

export const createComposerActions = (
  set: MessagesSet,
  get: MessagesGet
): Pick<
  MessagesSlice,
  | 'setComposerPrefill'
  | 'replaceComposerText'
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
          ...(subject !== undefined ? subjectOnSide(subject ?? null, sideOfThisPage()) : {}),
        },
        false,
        'setComposerPrefill'
      )
    },

    replaceComposerText: (text: string) => {
      set({ composerPrefill: { text, replace: true } }, false, 'replaceComposerText')
    },

    setComposerSubject: (subject: ComposerSubject | null) => {
      set(subjectOnSide(subject, sideOfThisPage()), false, 'setComposerSubject')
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
