'use client'

import { useEffect, useRef } from 'react'
import { typing } from '@/components/ui/typing-target'
import { filesMeant } from '@/shared/utils/clipboard-files'

const UNNAMED_PICTURE = /^image\.(png|jpe?g|gif|webp)$/i

const two = (value: number): string => String(value).padStart(2, '0')

const stamp = (at: Date): string =>
  `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}`

/** A copied picture has no name of its own: every browser says „image.png“, so a second one would ask about the first. */
export function namedWhenPasted(files: readonly File[], nameAt: (when: string) => string, at = new Date()): File[] {
  let unnamed = 0
  return files.map((file) => {
    const extension = UNNAMED_PICTURE.exec(file.name)?.[1]
    if (!extension) return file
    unnamed += 1
    const count = unnamed > 1 ? ` (${unnamed})` : ''
    return new File([file], `${nameAt(stamp(at))}${count}.${extension.toLowerCase()}`, { type: file.type, lastModified: file.lastModified })
  })
}

export function usePasteFiles(take: ((files: File[]) => void) | undefined): void {
  const latest = useRef(take)
  latest.current = take
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const run = latest.current
      if (!run || event.defaultPrevented || typing(event.target)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const files = filesMeant(event.clipboardData)
      if (files.length === 0) return
      event.preventDefault()
      run(files)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])
}
