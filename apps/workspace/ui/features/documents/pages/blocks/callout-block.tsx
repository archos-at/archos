'use client'

import { useState, type JSX } from 'react'
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { pageIconIn } from '@/lib/pages/page-icon'
import { CALLOUT_TONES, type CalloutTone } from '@/lib/text/page-directives'
import { CALLOUT_LOOK, CalloutSign } from '@/shared/components/MarkdownRenderer/page-elements'
import { IconPicker } from '../components/page-icon'
import { isCalloutTone } from '../lib/page-elements'

export function CalloutBlock({ node, editor, updateAttributes }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [open, setOpen] = useState(false)
  const tone: CalloutTone = isCalloutTone(node.attrs.tone) ? node.attrs.tone : 'note'
  const icon = pageIconIn(node.attrs.icon as string | null)
  const word = icon ?? t(`callout.tones.${tone}`)
  const choose = (sign: { tone?: CalloutTone; icon: string | null }) => {
    setOpen(false)
    updateAttributes(sign)
  }
  return (
    <NodeViewWrapper className="bg-desk rounded-surface my-2 flex gap-2 py-2.5 pr-4 pl-2.5" data-testid="page-callout" data-tone={tone}>
      <div contentEditable={false} className="flex shrink-0 select-none">
        {editor.isEditable ? (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-attr="page-callout-tone"
                className="size-7 pointer-coarse:size-11"
                aria-label={`${t('callout.tone')}: ${word}`}
                data-testid="page-callout-tone"
              >
                <CalloutSign tone={tone} icon={icon} />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-88 p-0" aria-label={t('callout.tone')} data-testid="page-callout-signs">
              <ToggleGroup
                type="single"
                value={icon ? '' : tone}
                aria-label={t('callout.tone')}
                className="flex-wrap justify-start gap-1 px-2 pt-2"
                onValueChange={(next) => choose({ tone: isCalloutTone(next) ? next : tone, icon: null })}
              >
                {CALLOUT_TONES.map((one) => {
                  const { icon: Icon, ink } = CALLOUT_LOOK[one]
                  return (
                    <ToggleGroupItem key={one} value={one} size="sm" data-attr="page-callout-tone">
                      <Icon aria-hidden className={ink} />
                      {t(`callout.tones.${one}`)}
                    </ToggleGroupItem>
                  )
                })}
              </ToggleGroup>
              <IconPicker chosen={icon} onPick={(picked) => choose({ icon: picked })} />
            </PopoverContent>
          </Popover>
        ) : (
          <span className="flex size-7 items-center justify-center" role="img" aria-label={word}>
            <CalloutSign tone={tone} icon={icon} />
          </span>
        )}
      </div>
      <NodeViewContent className="min-w-0 flex-1 [&>div>*:first-child]:mt-0.5 [&>div>*:last-child]:mb-0.5" />
    </NodeViewWrapper>
  )
}
