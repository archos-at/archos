'use client'

import { useEffect } from 'react'
import { takeCarried } from '@/shared/carried-to-chat'
import { useChatStore } from '../store'

export function useCarriedToChat(waiting: boolean): void {
  const attachFiles = useChatStore((state) => state.attachFiles)
  const askThroughComposer = useChatStore((state) => state.askThroughComposer)
  useEffect(() => {
    if (waiting) return
    const { files, message } = takeCarried()
    if (message) askThroughComposer(message, files)
    else if (files.length > 0) attachFiles(files)
  }, [waiting, attachFiles, askThroughComposer])
}
