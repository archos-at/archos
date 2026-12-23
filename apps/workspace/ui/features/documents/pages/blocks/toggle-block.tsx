'use client'

import { useEffect, useState, type JSX } from 'react'
import { NodeViewContent, NodeViewWrapper, useEditorState, type ReactNodeViewProps } from '@tiptap/react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { toggleLevel, type ToggleLevel } from '../lib/page-elements'
import { isPassageShownIn } from '../lib/page-passages'

const AS_HEADING: Readonly<Record<ToggleLevel, string>> = {
  1: 'mt-8 [&>div>*:first-child]:text-2xl',
  2: 'mt-7 [&>div>*:first-child]:text-xl',
  3: 'mt-5 [&>div>*:first-child]:text-base',
}

export function ToggleBlock({ node, editor, getPos }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const summary = node.firstChild
  const [open, setOpen] = useState(() => editor.isEditable && summary?.content.size === 0)
  const { writingInside, holdsShown } = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const at = getPos()
      if (at === undefined) return { writingInside: false, holdsShown: false }
      const inside = { from: at + 1 + (summary?.nodeSize ?? 0), to: at + node.nodeSize }
      const { from } = current.state.selection
      return { writingInside: current.isFocused && from > inside.from && from < inside.to, holdsShown: isPassageShownIn(current.state, inside) }
    },
  })
  useEffect(() => {
    if (holdsShown) setOpen(true)
  }, [holdsShown])
  const shown = open || writingInside
  const level = toggleLevel(node.attrs.level)
  return (
    <NodeViewWrapper className={cn('my-1 flex scroll-mt-16 gap-1', level && AS_HEADING[level])} data-testid="page-toggle" data-open={shown} data-level={level ?? undefined}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        contentEditable={false}
        className="text-muted-foreground hover:text-foreground mt-0.5 -ml-1 size-6 select-none pointer-coarse:-mt-2 pointer-coarse:size-11"
        aria-expanded={shown}
        aria-label={t(shown ? 'toggle.close' : 'toggle.open')}
        data-attr="page-toggle"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (writingInside) {
            const at = getPos()
            if (at !== undefined) editor.commands.setTextSelection(at + 1 + (summary?.nodeSize ?? 2) - 1)
          }
          setOpen(!shown)
        }}
      >
        <ChevronRight className={cn('transition-[rotate] duration-(--motion-quick) motion-reduce:transition-none', shown && 'rotate-90')} />
      </Button>
      <NodeViewContent className={cn('min-w-0 flex-1', !shown && '[&>div>*:not(:first-child)]:hidden')} />
    </NodeViewWrapper>
  )
}
