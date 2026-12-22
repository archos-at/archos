'use client'

import { useEffect } from 'react'
import { takeCarriedFiles } from '@/shared/carried-files'
import { useChatStore } from '../store'

export function useCarriedFiles(waiting: boolean): void {
  const attachFiles = useChatStore((state) => state.attachFiles)
  useEffect(() => {
    if (waiting) return
    const files = takeCarriedFiles()
    if (files.length > 0) attachFiles(files)
  }, [waiting, attachFiles])
}
