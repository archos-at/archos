'use client'

import { useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { useOpenModel } from '@/features/cad'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { PROGRAM_TASK_PARAMETER, programTaskOf } from '@/lib/cad/program-page'
import { dropUrlParams } from '@/shared/utils/drop-url-params'

/** An item of the program's own menu asks what the tile of the same name asks, once, when the new chat and the model are there. For the page: the tiles stand in it twice. */
export function useTaskOfProgram(): void {
  const t = useTranslations(cadCopy)
  const params = useSearchParams()
  const task = programTaskOf(params?.get(PROGRAM_TASK_PARAMETER))
  const isNewChat = !params?.has('new')
  const send = useChatStore((state) => state.chatSendFn)
  const asked = useRef(false)
  const open = useOpenModel()
  const model = open?.inside ? open.model : null
  const name = model && (model.projectName || t('connect.untitled'))
  useEffect(() => {
    if (!task) asked.current = false
    if (!task || !name || !isNewChat || !send || asked.current) return
    asked.current = true
    dropUrlParams(PROGRAM_TASK_PARAMETER)
    send(t(`starters.questions.${task}`, { model: name }))
  }, [task, name, isNewChat, send, t])
}
