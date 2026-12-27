'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { NotebookText, SquarePlus } from 'lucide-react'
import { toast } from 'sonner'
import type { ActionMenuItemEntry } from '@/components/ui/action-menu'
import { useMayStartPageIn } from '@/hooks/use-new-page-offer'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { KeptAnswer } from '../lib/answer-page/answer-page'
import type { Kept } from '../lib/answer-page/keep-answer'
import {
  forgetPageOfAnswer,
  keepOnce,
  keptOnPages,
  noteAddedToPage,
  noteSavedAsPage,
  useIsBeingKept,
  useKeptOnPages,
  type KeptOnPage,
} from '../stores/kept-answers-store'

export interface KeepAnswerOptions {
  /** Absent while there is no answer to keep. */
  messageId: string | undefined
  projectId: string | null
  answer: () => KeptAnswer
}

export interface KeepAnswer {
  offered: boolean
  maySave: boolean
  /** The page made of this answer since the chat was opened. */
  saved: KeptOnPage | null
  holding: ReadonlySet<string>
  busy: boolean
  picking: boolean
  setPicking: (picking: boolean) => void
  saveOrOpen: () => void
  addTo: (page: KeptOnPage) => void
  entries: ActionMenuItemEntry[]
}

type Refusal = Extract<Kept, { ok: false }>['refusal']

const notSaved = (refusal: Refusal): string => (refusal === 'noRight' || refusal === 'screened' ? refusal : 'failed')
const notAdded = (refusal: Refusal): string => (refusal === null || refusal === 'screened' ? 'failed' : refusal)

const loadKeeping = () => import('../lib/answer-page/keep-answer')

export function useKeepAnswer({ messageId, projectId, answer }: KeepAnswerOptions): KeepAnswer {
  const t = useTranslations(chatCopy)
  const router = useRouter()
  const mayStartInProject = useMayStartPageIn(projectId)
  const { saved, addedTo } = useKeptOnPages(messageId)
  const busy = useIsBeingKept(messageId)
  const [picking, setPicking] = useState(false)
  const maySave = projectId === null || mayStartInProject

  const open = useStableCallback(async (page: KeptOnPage): Promise<void> => {
    const opened = await loadKeeping()
      .then(({ openKeptPage }) => openKeptPage(page))
      .catch(() => 'elsewhere' as const)
    if (opened === 'elsewhere') router.push(page.href)
    if (opened !== 'gone') return
    if (messageId) forgetPageOfAnswer(messageId, page.id)
    toast.error(t('answerPage.noLongerThere'))
  })

  const toOpen = (page: KeptOnPage) => ({ action: { label: t('answerPage.open'), onClick: () => void open(page) } })

  const save = async (answerId: string): Promise<void> => {
    const kept = await loadKeeping().then(({ saveAnswerAsPage }) => saveAnswerAsPage(answer()))
    if (kept.ok) {
      noteSavedAsPage(answerId, kept.page)
      toast.success(t('answerPage.saved'), toOpen(kept.page))
      return
    }
    toast.error(t(`answerPage.notSaved.${notSaved(kept.refusal)}`, { title: kept.title }))
  }

  const saveOrOpen = useStableCallback(() => {
    if (!messageId) return
    const page = keptOnPages(messageId).saved
    if (page) return void open(page)
    void keepOnce(messageId, () => save(messageId)).catch(() => toast.error(t('answerPage.notSaved.failed')))
  })

  const add = async (answerId: string, page: KeptOnPage): Promise<void> => {
    const kept = await loadKeeping().then(({ addAnswerToPage }) => addAnswerToPage(answer(), page))
    if (kept.ok) {
      noteAddedToPage(answerId, kept.page)
      toast.success(t('answerPage.added', { title: page.title }), toOpen(kept.page))
      return
    }
    const reachable = kept.refusal !== null && kept.refusal !== 'gone'
    toast.error(t(`answerPage.notAdded.${notAdded(kept.refusal)}`, { title: page.title }), reachable ? toOpen(page) : undefined)
  }

  const addTo = useStableCallback((page: KeptOnPage) => {
    setPicking(false)
    if (!messageId) return
    const kept = keptOnPages(messageId)
    const already = [kept.saved, ...kept.addedTo].find((held) => held?.id === page.id)
    if (already) {
      toast(t('answerPage.alreadyAdded', { title: page.title }), toOpen(already))
      return
    }
    void keepOnce(messageId, () => add(messageId, page)).catch(() => toast.error(t('answerPage.notAdded.failed', { title: page.title })))
  })

  const holding = useMemo(() => new Set([saved, ...addedTo].flatMap((page) => (page ? [page.id] : []))), [saved, addedTo])

  const saveEntry: ActionMenuItemEntry = {
    type: 'item',
    id: 'save-as-page',
    label: t(saved ? 'answerPage.openSaved' : 'answerPage.save'),
    icon: NotebookText,
    disabled: busy,
    onSelect: saveOrOpen,
    testId: saved ? 'answer-page-open' : 'answer-page-save',
    attr: saved ? 'answer-page-open' : 'answer-page-save',
  }
  const addEntry: ActionMenuItemEntry = {
    type: 'item',
    id: 'add-to-page',
    label: t('answerPage.add'),
    icon: SquarePlus,
    disabled: busy,
    movesFocus: true,
    onSelect: () => setPicking(true),
    testId: 'answer-page-add',
    attr: 'answer-page-add',
  }

  return {
    offered: Boolean(messageId),
    maySave,
    saved,
    holding,
    busy,
    picking,
    setPicking,
    saveOrOpen,
    addTo,
    entries: maySave || saved ? [saveEntry, addEntry] : [addEntry],
  }
}
