'use client'

import type { JSX } from 'react'
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@/components/ui/menu'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { CALLOUT_LOOK } from '@/shared/components/MarkdownRenderer/page-elements'
import { CALLOUT_TONES, isCalloutTone, type CalloutTone } from '../lib/page-elements'

export function CalloutBlock({ node, editor, updateAttributes }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tone: CalloutTone = isCalloutTone(node.attrs.tone) ? node.attrs.tone : 'note'
  const { icon: Icon, ink } = CALLOUT_LOOK[tone]
  const word = t(`callout.tones.${tone}`)
  return (
    <NodeViewWrapper className="bg-desk rounded-surface my-2 flex gap-2 py-2.5 pr-4 pl-2.5" data-testid="page-callout" data-tone={tone}>
      <div contentEditable={false} className="flex shrink-0 select-none">
        {editor.isEditable ? (
          <Menu>
            <MenuTrigger
              render={<Button type="button" variant="ghost" size="icon" data-attr="page-callout-tone" className={cn('size-7 pointer-coarse:size-11', ink)} />}
              aria-label={`${t('callout.tone')}: ${word}`}
              data-testid="page-callout-tone"
            >
              <Icon aria-hidden />
            </MenuTrigger>
            <MenuContent align="start" aria-label={t('callout.tone')}>
              <MenuRadioGroup value={tone} aria-label={t('callout.tone')} onValueChange={(next) => updateAttributes({ tone: next })}>
                {CALLOUT_TONES.map((one) => (
                  <MenuRadioItem key={one} value={one} data-attr="page-callout-tone">
                    {t(`callout.tones.${one}`)}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
        ) : (
          <span className={cn('flex size-7 items-center justify-center', ink)} role="img" aria-label={word}>
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <NodeViewContent className="min-w-0 flex-1 [&>div>*:first-child]:mt-0.5 [&>div>*:last-child]:mb-0.5" />
    </NodeViewWrapper>
  )
}
