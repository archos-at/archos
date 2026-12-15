'use client'

import type { JSX } from 'react'
import { Box, SquareDashed, X } from 'lucide-react'
import { Chip } from '@/components/ui/chip'
import { dropAskFrame, useAskFrame } from '@/features/chat/ask-frame'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isFilePeekVisible, useFilePreviewStore } from './stores/file-preview-store'

const WHOLE = 0.95

const wholePage = ({ w, h }: { w: number; h: number }) => w >= WHOLE && h >= WHOLE

export function ComposerFrameChip(): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const frame = useAskFrame((state) => state.frame)
  const beside = useFilePreviewStore((state) => isFilePeekVisible(state) && state.file?.id === frame?.documentId)
  if (!frame || !beside) return null
  const element = 'element' in frame ? frame.element : null
  const clear = t(element ? 'assignment.elementClear' : 'assignment.frameClear')
  const label = element
    ? t('assignment.askingAboutElement', { name: element.name?.trim() || element.ifcClass || element.globalId })
    : 'region' in frame &&
      t(wholePage(frame.region) ? 'assignment.askingAboutPage' : 'assignment.askingAboutFrame', { page: frame.region.page })
  return (
    <Chip variant="outline" size="md" className="mb-2 gap-1.5 self-start pr-0.5" data-testid="composer-frame-chip">
      {element ? <Box aria-hidden /> : <SquareDashed aria-hidden />}
      <span className="min-w-0 truncate">{label}</span>
      <button
        type="button"
        data-attr="composer-frame-clear"
        aria-label={clear}
        title={clear}
        onClick={() => dropAskFrame(frame.documentId)}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 rounded-full p-0.5 outline-none focus-visible:ring-2 pointer-coarse:size-11 pointer-coarse:p-3"
      >
        <X className="size-3" aria-hidden />
      </button>
    </Chip>
  )
}
