'use client'

import { useCallback, useEffect, useState, type JSX } from 'react'
import { NodeViewContent, NodeViewWrapper, useEditorState, type ReactNodeViewProps } from '@tiptap/react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { toggleLevel, type ToggleLevel } from '@/lib/text/page-directives'
import { isToggleOpen, setToggleOpen } from '../lib/open-toggles'
import { isPassageShownIn } from '../lib/page-passages'

const AS_HEADING: Readonly<Record<ToggleLevel, string>> = {
  1: 'mt-8 [&>div>*:first-child]:text-2xl',
  2: 'mt-7 [&>div>*:first-child]:text-xl',
  3: 'mt-5 [&>div>*:first-child]:text-base',
}

export function ToggleBlock({ node, editor, getPos }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { isOpen, holdsShown } = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const at = getPos()
      if (at === undefined) return { isOpen: false, holdsShown: false }
      const inside = { from: at + 1 + (node.firstChild?.nodeSize ?? 0), to: at + node.nodeSize }
      return { isOpen: isToggleOpen(state, at), holdsShown: isPassageShownIn(state, inside) }
    },
  })
  const setOpen = useCallback(
    (open: boolean): void => {
      const at = getPos()
      if (at !== undefined) setToggleOpen(editor, at, open)
    },
    [editor, getPos]
  )
  const [isArriving, setIsArriving] = useState(false)
  useEffect(() => {
    if (holdsShown) setOpen(true)
  }, [holdsShown, setOpen])
  const level = toggleLevel(node.attrs.level)
  return (
    <NodeViewWrapper className={cn('my-1 flex scroll-mt-16 gap-1', level && AS_HEADING[level])} data-testid="page-toggle" data-open={isOpen} data-level={level ?? undefined}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        contentEditable={false}
        className="text-muted-foreground hover:text-foreground mt-0.5 -ml-1 size-6 select-none pointer-coarse:-mt-2 pointer-coarse:size-11"
        aria-expanded={isOpen}
        aria-label={t(isOpen ? 'toggle.close' : 'toggle.open')}
        data-attr="page-toggle"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          setIsArriving(!isOpen && node.childCount > 1)
          setOpen(!isOpen)
        }}
      >
        <ChevronRight className={cn('transition-[rotate] duration-(--motion-quick) motion-reduce:transition-none', isOpen && 'rotate-90')} />
      </Button>
      <NodeViewContent
        className={cn('min-w-0 flex-1', !isOpen && '[&>div>*:not(:first-child)]:hidden', isArriving && '[&>div>*:not(:first-child)]:animate-arrive')}
        onAnimationEnd={() => setIsArriving(false)}
      />
    </NodeViewWrapper>
  )
}
