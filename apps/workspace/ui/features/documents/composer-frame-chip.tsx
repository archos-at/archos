'use client'

import { Arrival } from '@/components/motion/height-arrival'
import type { JSX } from 'react'
import { Box, SquareDashed, TextQuote, X } from 'lucide-react'
import { Chip } from '@/components/ui/chip'
import { dropAskFrame, useAskFrame, type AskFrame } from '@/features/chat/ask-frame'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isFilePeekVisible, useFilePreviewStore } from './stores/file-preview-store'

const WHOLE = 0.95

const wholePage = ({ w, h }: { w: number; h: number }) => w >= WHOLE && h >= WHOLE

const QUOTED = 60

const quoted = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > QUOTED ? `${flat.slice(0, QUOTED).trimEnd()}…` : flat
}

export function ComposerFrameChip(): JSX.Element {
  const frame = useAskFrame((state) => state.frame)
  const beside = useFilePreviewStore((state) => isFilePeekVisible(state) && state.file?.id === frame?.documentId)
  return <Arrival>{frame && beside && <FrameChip frame={frame} />}</Arrival>
}

function FrameChip({ frame }: { frame: AskFrame }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [Icon, label, clear] =
    'element' in frame
      ? [
          Box,
          t('assignment.askingAboutElement', { name: frame.element.name?.trim() || frame.element.ifcClass || frame.element.globalId }),
          t('assignment.elementClear'),
        ]
      : 'passage' in frame
        ? [TextQuote, t('assignment.askingAboutPassage', { text: quoted(frame.passage.text) }), t('assignment.passageClear')]
        : [
            SquareDashed,
            t(wholePage(frame.region) ? 'assignment.askingAboutPage' : 'assignment.askingAboutFrame', { page: frame.region.page }),
            t('assignment.frameClear'),
          ]
  return (
    <Chip variant="outline" size="md" className="mb-2 gap-1.5 self-start pr-0.5" data-testid="composer-frame-chip">
      <Icon aria-hidden />
      <span className="min-w-0 truncate">{label}</span>
      <button
        type="button"
        data-attr="composer-frame-clear"
        aria-label={clear}
        title={clear}
        onClick={() => dropAskFrame(frame.documentId)}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 rounded-full p-0.5 focus-visible:ring-2 pointer-coarse:size-11 pointer-coarse:p-3"
      >
        <X className="size-3" aria-hidden />
      </button>
    </Chip>
  )
}
