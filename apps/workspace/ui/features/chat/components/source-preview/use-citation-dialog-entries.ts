'use client'

import { Copy, Link2, PanelRight } from 'lucide-react'
import { toast } from 'sonner'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { CitationRef } from '../../lib/citations'
import { citationViewerAction, runViewerActionNow, useViewerBesideChat } from '../../lib/viewer-actions'
import { useSourceCitationCopy } from '../CopyCitation'
import { useCitationLinkCopy } from '../CopyCitationLink'
import type { DocumentTarget } from './document-target'

export const useCitationCopyEntries = (shown: CitationRef | undefined): ActionMenuEntry[] => {
  const t = useTranslations(chatCopy)
  const copySource = useSourceCitationCopy()
  const copyLink = useCitationLinkCopy()
  if (!shown) return []
  return [
    {
      type: 'item',
      id: 'copy-citation',
      label: t('answerSources.copyCitation'),
      icon: Copy,
      onSelect: () => void copySource(shown, () => toast.success(t('answerSources.citationCopied'))),
      attr: 'citation-copy',
    },
    {
      type: 'item',
      id: 'copy-link',
      label: t('citationPeek.copyLink'),
      icon: Link2,
      onSelect: () => void copyLink(shown, () => toast.success(t('citationPeek.linkCopied'))),
      attr: 'citation-copy-link',
    },
  ]
}

type CitedPlace = Pick<Parameters<typeof citationViewerAction>[0], 'page' | 'passage' | 'regions'>

export const useBesideChatEntries = (target: DocumentTarget, place: CitedPlace, onShown: () => void): ActionMenuEntry[] => {
  const t = useTranslations(chatCopy)
  const besideChat = useViewerBesideChat()
  const { document } = target
  if (!besideChat || document.type !== 'stored' || document.shelf === 'session') return []
  const openBeside = async (): Promise<void> => {
    const result = await runViewerActionNow(
      citationViewerAction({ documentId: document.id, documentName: document.filename, contentType: document.contentType, ...place })
    )
    if (result.outcome === 'shown') onShown()
    else if (result.outcome !== 'superseded')
      toast.error(t(result.outcome === 'refused' ? `viewerActions.refused.${result.reason}` : 'viewerActions.status.failed'))
  }
  return [
    {
      type: 'item',
      id: 'open-beside',
      label: t('sourcePreview.openBesideChat'),
      icon: PanelRight,
      onSelect: () => void openBeside(),
      attr: 'chat-open-beside',
    },
  ]
}
