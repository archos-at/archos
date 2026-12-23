import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { Check, ChevronRight, FileText, NotebookText, Workflow } from 'lucide-react'
import type { OpeningBlock, OpeningRun, PageOpening } from '@/lib/pages/opening-wire'
import { PAGE_CARD_DIRECTIVE } from '@/lib/text/page-directives'
import { cn } from '@/lib/utils'
import { loadThumbnail } from '../lib/thumbnail-cache'
import { CALLOUT_LOOK } from '@/shared/components/MarkdownRenderer/page-elements'

const HEADING = { 1: 'text-2xl', 2: 'text-xl', 3: 'text-base' } as const
const RUN_LOOK = {
  strong: 'text-foreground/80 font-medium',
  link: 'decoration-foreground/30 underline underline-offset-2',
  code: 'bg-desk rounded-sm px-1 font-mono text-[0.85em]',
} as const
const ITEM_INSET = ['', 'pl-6', 'pl-12'] as const

const Words = ({ runs }: { runs: readonly OpeningRun[] }): JSX.Element => (
  <>
    {runs.map(({ text, look }, at) => (
      <span key={at} className={look && RUN_LOOK[look]}>
        {text}
      </span>
    ))}
  </>
)

function ItemMark({ mark }: { mark: Extract<OpeningBlock, { kind: 'item' }>['mark'] }): JSX.Element {
  if (mark === 'done') {
    return (
      <span className="bg-primary text-primary-foreground mt-1 flex size-4 shrink-0 items-center justify-center rounded-[4px]">
        <Check className="size-3" strokeWidth={3} />
      </span>
    )
  }
  if (mark === 'open') return <span className="border-foreground/40 mt-1 size-4 shrink-0 rounded-[4px] border-[1.5px]" />
  if (mark === 'bullet') return <span className="bg-foreground/50 mr-0.5 ml-1 mt-2.5 size-1.5 shrink-0 rounded-full" />
  return <span className="min-w-4 shrink-0 tabular-nums">{mark}.</span>
}

function Picture({ documentId, leads }: { documentId: string; leads: boolean }): JSX.Element | null {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let left = false
    loadThumbnail(documentId).then(
      ({ url }) => !left && setSrc(url),
      () => undefined
    )
    return () => {
      left = true
    }
  }, [documentId])
  if (src === null) return null
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" onError={() => setSrc(null)} className={leads ? 'bg-desk -mx-6 -mt-5 mb-1 h-28 w-[calc(100%+3rem)] max-w-none object-cover' : 'bg-desk rounded-surface max-h-40 w-full object-cover'} />
}

const Box = ({ children, className }: { children: ReactNode; className?: string }): JSX.Element => (
  <div className={cn('bg-desk rounded-surface flex items-start gap-2.5 px-3.5 py-2.5', className)}>{children}</div>
)

function Block({ block, leads }: { block: OpeningBlock; leads: boolean }): JSX.Element {
  switch (block.kind) {
    case 'heading':
      return <p className={cn('text-foreground font-medium leading-snug', HEADING[block.level], !leads && 'mt-1.5')}><Words runs={block.runs} /></p>
    case 'text':
      return <p className="line-clamp-3 whitespace-pre-line"><Words runs={block.runs} /></p>
    case 'quote':
      return <p className="border-foreground/30 line-clamp-2 border-l-2 pl-3.5"><Words runs={block.runs} /></p>
    case 'toggle':
      return (
        <p className="text-foreground flex items-start gap-1.5 font-medium">
          <ChevronRight className="mt-1 size-4 shrink-0" />
          <span className="min-w-0"><Words runs={block.runs} /></span>
        </p>
      )
    case 'item':
      return (
        <p className={cn('flex items-start gap-2', ITEM_INSET[block.depth])}>
          <ItemMark mark={block.mark} />
          <span className={cn('line-clamp-2 min-w-0', block.mark === 'done' && 'line-through opacity-70')}><Words runs={block.runs} /></span>
        </p>
      )
    case 'callout': {
      const { icon: Icon, ink } = CALLOUT_LOOK[block.tone]
      return (
        <Box>
          <Icon className={cn('mt-1 size-4 shrink-0', ink)} />
          <Blocks blocks={block.blocks} />
        </Box>
      )
    }
    case 'columns':
      return (
        <div className="grid auto-cols-fr grid-flow-col gap-3">
          {block.columns.map((blocks, at) => <Blocks key={at} blocks={blocks} />)}
        </div>
      )
    case 'table':
      return (
        <div className="border-foreground/15 rounded-control overflow-hidden border text-sm whitespace-nowrap">
          <table className="divide-foreground/15 w-full divide-y">
            <tbody className="divide-foreground/15 divide-y">
              {block.rows.map((row, at) => (
                <tr key={at} className={cn('divide-foreground/15 divide-x', at === 0 && 'bg-desk text-foreground font-medium')}>
                  {row.map((cell, column) => <td key={column} className="px-2 py-1">{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'picture':
      return <Picture documentId={block.documentId} leads={leads} />
    case 'card': {
      const Icon = block.card === PAGE_CARD_DIRECTIVE ? NotebookText : FileText
      return (
        <p className="text-foreground flex items-center gap-2 font-medium">
          <Icon className="text-muted-foreground size-4 shrink-0" />
          <span className="truncate">{block.title}</span>
        </p>
      )
    }
    case 'code':
      return <Box className="overflow-hidden whitespace-pre font-mono text-[13px] leading-relaxed">{block.text}</Box>
    case 'drawing':
      return <Box className="text-muted-foreground h-24 items-center justify-center"><Workflow className="size-8" strokeWidth={1.25} /></Box>
    case 'rule':
      return <div className="border-foreground/15 my-1.5 border-t" />
  }
}

const Blocks = ({ blocks, lead = false }: { blocks: readonly OpeningBlock[]; lead?: boolean }): JSX.Element => (
  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
    {blocks.map((block, at) => <Block key={at} block={block} leads={lead && at === 0} />)}
  </div>
)

/** The start of a page as a small sheet that runs off the foot of its tile: for the eye only, its name stands beside it. */
export const PageMiniature = ({ opening, icon = null, footed = false }: { opening: PageOpening; icon?: string | null; footed?: boolean }): JSX.Element => (
  <div aria-hidden inert className="bg-desk absolute inset-0 overflow-hidden" data-testid="page-miniature">
    <div className="bg-sheet duration-quick absolute inset-x-4 top-4 -bottom-2 overflow-hidden rounded-t-[4px] shadow-md transition-transform ease-out group-hover/tile:-translate-y-1 motion-reduce:transition-none">
      <div className={cn('absolute inset-0', footed && '[mask-image:linear-gradient(to_bottom,black_45%,transparent_72%)]')}>
        <div className="text-muted-foreground flex w-[200%] origin-top-left scale-50 flex-col px-6 py-5 text-[15px] leading-normal break-words hyphens-auto">
          {icon && <span className="text-foreground mb-2 text-4xl leading-none">{icon}</span>}
          <Blocks blocks={opening} lead={!icon} />
        </div>
      </div>
    </div>
  </div>
)
