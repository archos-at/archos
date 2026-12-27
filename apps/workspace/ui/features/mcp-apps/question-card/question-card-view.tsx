'use client'

import { type JSX, type KeyboardEvent, useMemo, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { AskedQuestions, QuestionPanel, useQuestionDrafts } from '@/features/chat/question-card'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { sanitizeQuestions } from '@/lib/conversations/message-prompt'
import { tellAssistant } from '../host/call-tool'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { keepGiven, useGivenReplies } from './given-replies'

const attachesNothing = (): boolean => false

export function QuestionCardView({ app, input, result, hostContext }: ViewProps): JSX.Element {
  const t = useTranslations(mcpAppsCopy)
  const tChat = useTranslations(chatCopy)
  const asked = useMemo(() => sanitizeQuestions(input?.questions), [input])
  const [frame] = useState(() => crypto.randomUUID())
  const id = `${hostContext?.toolInfo?.id ?? frame}:${JSON.stringify(input?.questions)}`
  const given = useGivenReplies((state) => state.given[id])
  const questions = useQuestionDrafts({
    asking: asked && !given ? { id, questions: asked } : null,
    skipped: tChat('agentPrompt.questions.skipped'),
    isAttached: attachesNothing,
  })

  const take = async (reply: string | null): Promise<void> => {
    if (reply === null) return
    keepGiven(id, { reply, reached: 'sent' })
    questions?.forget()
    const refused = { isError: true }
    const answer = app.getHostCapabilities()?.message
      ? await app.sendMessage({ role: 'user', content: [{ type: 'text', text: reply }] }).catch(() => refused)
      : refused
    if (answer.isError) keepGiven(id, { reply, reached: (await tellAssistant(app, reply)) ? 'told' : 'nowhere' })
  }

  if (result?.isError) return <Unreadable />
  if (given) {
    return (
      <div className="flex flex-col gap-3">
        <AskedQuestions questions={asked ?? []} answers={given.reply} isAddressee />
        <Notice testId="question-card-given">{t(`questionCard.${given.reached}`)}</Notice>
      </div>
    )
  }
  if (!questions) return input ? <Unreadable /> : <Waiting />

  const answer = (): void => {
    if (questions.isAnswered) void take(questions.answer())
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    answer()
  }
  return (
    <div className="bg-card rounded-surface border-border border px-3 pt-2.5 pb-2 [--answers-height:none]">
      <QuestionPanel
        questions={questions}
        onPick={(option) => void take(questions.pick(option))}
        onGoTo={questions.goTo}
        onSkipRest={() => void take(questions.skipRest())}
      />
      <div className="flex items-end gap-2">
        <Textarea
          rows={1}
          value={questions.draft.own}
          aria-label={t('questionCard.field')}
          placeholder={tChat(questions.asked.options.length > 0 ? 'agentPrompt.questions.own' : 'agentPrompt.questions.free')}
          className="min-h-11 flex-1 resize-none border-0 bg-transparent shadow-none"
          onChange={(event) => questions.write(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <Button data-attr="chat-question-send" size="icon" className="size-11" aria-label={t('questionCard.send')} disabled={!questions.isAnswered} onClick={answer}>
          <ArrowUp aria-hidden />
        </Button>
      </div>
    </div>
  )
}
