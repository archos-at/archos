'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { Copy, ExternalLink, Globe, Pencil, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { ReceiptGlyph } from '@/components/motion/swap'
import { Toolbar, ToolbarButton, ToolbarPopover, ToolbarSeparator } from '@/components/ui/toolbar'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { PageView } from '@/lib/pages/page-wire'
import { useHoveredLink } from '../hooks/use-hovered-link'
import { keepSelectionShown } from '../lib/kept-selection'
import { leadsOutside } from '../lib/link-address'
import { writeLink, type LinkSpan } from '../lib/link-span'
import { openLink } from '../lib/page-links'
import { backToText } from '../lib/still-focus'
import { LinkField } from './link-field'

const shown = ({ href, title }: LinkSpan): string => (leadsOutside(href) ? href.replace(/^(?:https?:\/\/|mailto:|tel:)/i, '').replace(/\/$/, '') : (title ?? href))

/** What a link offers under the mouse, or under a finger while writing: where it goes, and copying, changing and removing it. */
export function LinkBar({ editor, page, isWriting, openDocument }: { editor: Editor; page: PageView; isWriting: boolean; openDocument: (href: string) => void }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const [isEditing, setIsEditing] = useState(false)
  const [isCopied, setIsCopied] = useState(false)
  const { hovered, stay, leave, close } = useHoveredLink(editor, isEditing)
  const place = useRef({ from: 0, to: 0 })
  useEffect(() => setIsCopied(false), [hovered])
  useEffect(() => {
    if (!isEditing) return
    const follow = ({ transaction: { mapping } }: { transaction: Transaction }): void => {
      place.current = { from: mapping.map(place.current.from, 1), to: mapping.map(place.current.to, -1) }
    }
    const leaveForText = (): void => {
      setIsEditing(false)
      close()
    }
    keepSelectionShown(editor, true)
    editor.on('transaction', follow)
    editor.on('focus', leaveForText)
    return () => {
      editor.off('transaction', follow)
      editor.off('focus', leaveForText)
      keepSelectionShown(editor, false)
    }
  }, [close, editor, isEditing])
  if (!hovered) return null
  const { span, anchor, isTapped } = hovered
  const follow = (): void => {
    close()
    openLink(span.href, openDocument)
  }
  const copy = (): void =>
    void navigator.clipboard.writeText(new URL(span.href, window.location.origin).href).then(
      () => setIsCopied(true),
      () => toast.error(t('toolbar.linkCopyFailed'))
    )
  const edit = (): void => {
    place.current = { from: span.from, to: span.to }
    editor.commands.setTextSelection(place.current)
    setIsEditing(true)
  }
  const leaveField = (): void => {
    editor.commands.setTextSelection(place.current.to)
    setIsEditing(false)
    close()
    backToText(editor)()
  }
  const remove = (): void => {
    writeLink(editor, isEditing ? place.current : span, null)
    if (isEditing) return leaveField()
    close()
    backToText(editor)()
  }
  return (
    <ToolbarPopover anchor={anchor} label={t('toolbar.linkBar')} side="bottom">
      {isEditing ? (
        <LinkField
          current={span.href}
          page={page}
          onLink={({ href, title }) => {
            writeLink(editor, place.current, { href, title: title ?? null })
            leaveField()
          }}
          onRemove={remove}
          onLeave={leaveField}
        />
      ) : (
        <Toolbar aria-label={t('toolbar.linkBar')} className="max-w-[calc(100vw-1rem)]" onMouseDown={(event) => event.preventDefault()} onPointerMove={stay} onPointerLeave={({ pointerType }) => pointerType !== 'touch' && leave()} data-testid="page-link-bar">
          <Globe className="text-muted-foreground ml-2 size-3.5 shrink-0" aria-hidden />
          <span className="max-w-72 min-w-0 flex-1 truncate px-1.5 text-xs" title={span.href} data-testid="page-link-address">
            {shown(span)}
          </span>
          <ToolbarSeparator />
          {isTapped && (
            <ToolbarButton aria-label={t('toolbar.linkOpen')} title={t('toolbar.linkOpen')} data-attr="page-link-open" onClick={follow}>
              <ExternalLink aria-hidden />
            </ToolbarButton>
          )}
          <ToolbarButton aria-label={t(isCopied ? 'toolbar.linkCopied' : 'toolbar.linkCopy')} title={t(isCopied ? 'toolbar.linkCopied' : 'toolbar.linkCopy')} data-attr="page-link-copy" onClick={copy}>
            <ReceiptGlyph done={isCopied}>
              <Copy aria-hidden />
            </ReceiptGlyph>
          </ToolbarButton>
          {isWriting && (
            <>
              <ToolbarButton aria-label={t('toolbar.linkEdit')} title={t('toolbar.linkEdit')} data-attr="page-link-edit" onClick={edit}>
                <Pencil aria-hidden />
              </ToolbarButton>
              <ToolbarButton aria-label={t('toolbar.linkRemove')} title={t('toolbar.linkRemove')} data-attr="page-link-remove" onClick={remove}>
                <Unlink aria-hidden />
              </ToolbarButton>
            </>
          )}
        </Toolbar>
      )}
    </ToolbarPopover>
  )
}
