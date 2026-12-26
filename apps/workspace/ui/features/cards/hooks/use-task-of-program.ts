'use client'

import { useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { PROGRAM_TASK_PARAMETER, programTaskOf } from '@/lib/cad/program-page'
import type { CadModelView } from '@/lib/cad/wire'
import { dropUrlParams } from '@/shared/utils/drop-url-params'

/** An item of the program's own menu asks what the tile of the same name asks, once, when the new chat and the model are there. */
export function useTaskOfProgram(model: Pick<CadModelView, 'projectName'> | null): void {
  const t = useTranslations(cadCopy)
  const params = useSearchParams()
  const task = programTaskOf(params?.get(PROGRAM_TASK_PARAMETER))
  const isNewChat = !params?.has('new')
  const send = useChatStore((state) => state.chatSendFn)
  const asked = useRef(false)
  const name = model && (model.projectName || t('connect.untitled'))
  useEffect(() => {
    if (!task) asked.current = false
    if (!task || !name || !isNewChat || !send || asked.current) return
    asked.current = true
    dropUrlParams(PROGRAM_TASK_PARAMETER)
    send(t(`starters.questions.${task}`, { model: name }))
  }, [task, name, isNewChat, send, t])
}
