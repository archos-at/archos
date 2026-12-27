import { cn } from '@/lib/utils'

const PLACEHOLDER = cn(
  '[&_.is-empty[data-placeholder]]:before:text-muted-foreground/70 [&_.is-empty[data-placeholder]]:before:pointer-events-none',
  '[&_.is-empty[data-placeholder]]:before:float-left [&_.is-empty[data-placeholder]]:before:h-0',
  '[&_.is-empty[data-placeholder]]:before:content-[attr(data-placeholder)]'
)
const HEADINGS = cn(
  '[&_:is(h1,h2,h3,h4,h5,h6)]:text-foreground [&_:is(h1,h2,h3,h4,h5,h6)]:font-medium [&_:is(h1,h2,h3,h4,h5,h6)]:scroll-mt-16',
  '[&_h1]:mt-8 [&_h1]:mb-2 [&_h1]:text-2xl [&_h2]:mt-7 [&_h2]:mb-2 [&_h2]:text-xl [&_h3]:mt-5 [&_h3]:mb-1 [&_h3]:text-base [&_:is(h4,h5,h6)]:mt-4 [&_:is(h4,h5,h6)]:mb-1 [&_:is(h4,h5,h6)]:text-sm'
)
const LISTS = cn(
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_:is(ul,ol)]:my-1 [&_li]:my-0.5 [&_li>p]:my-0.5 [&_ol>li]:marker:tabular-nums',
  '[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0 [&_li[data-checked]]:flex [&_li[data-checked]]:gap-1.5 [&_li[data-checked]>div]:min-w-0 [&_li[data-checked]>div]:flex-1 [&_li[data-checked]>div>p]:my-0.5',
  '[&_li[data-checked]>label]:-ml-1 [&_li[data-checked]>label]:flex [&_li[data-checked]>label]:h-7 [&_li[data-checked]>label]:items-center [&_li[data-checked]>label]:select-none',
  'pointer-coarse:[&_li[data-checked]>label]:-ml-3 pointer-coarse:[&_li[data-checked]>label]:size-11 pointer-coarse:[&_li[data-checked]>label]:justify-center',
  'pointer-coarse:[&_li[data-checked]]:gap-0 pointer-coarse:[&_li[data-checked]>div]:pt-1.5',
  '[&_li[data-checked=true]>div>p:first-child]:text-muted-foreground [&_li[data-checked=true]>div>p:first-child]:line-through'
)
/** 24 px to click, 44 px to touch, around a box as small as the text. */
const CHECKBOXES = cn(
  '[&_li[data-checked]_input]:relative [&_li[data-checked]_input]:rounded-control [&_li[data-checked]_input]:size-6 [&_li[data-checked]_input]:cursor-pointer [&_li[data-checked]_input]:appearance-none',
  "[&_li[data-checked]_input]:before:absolute [&_li[data-checked]_input]:before:inset-1 [&_li[data-checked]_input]:before:content-[''] pointer-coarse:[&_li[data-checked]_input]:before:inset-0.5",
  '[&_li[data-checked]_input]:before:rounded-inline [&_li[data-checked]_input]:before:border [&_li[data-checked]_input]:before:border-(--ds-line-strong) [&_li[data-checked]_input:hover]:before:bg-hover',
  '[&_li[data-checked]_input:checked]:before:border-primary [&_li[data-checked]_input:checked]:before:bg-primary',
  "[&_li[data-checked]_input:checked]:after:absolute [&_li[data-checked]_input:checked]:after:top-1/2 [&_li[data-checked]_input:checked]:after:left-1/2 [&_li[data-checked]_input:checked]:after:h-2 [&_li[data-checked]_input:checked]:after:w-1 [&_li[data-checked]_input:checked]:after:content-['']",
  '[&_li[data-checked]_input:checked]:after:border-primary-foreground [&_li[data-checked]_input:checked]:after:-translate-x-1/2 [&_li[data-checked]_input:checked]:after:-translate-y-[60%] [&_li[data-checked]_input:checked]:after:rotate-45 [&_li[data-checked]_input:checked]:after:border-r-[1.5px] [&_li[data-checked]_input:checked]:after:border-b-[1.5px]'
)
const TEXT = cn(
  '[&_p]:my-1.5 [&_p]:min-h-[1.5em] [&_strong]:font-medium',
  '[&_blockquote]:border-foreground/30 [&_blockquote]:my-2 [&_blockquote]:border-l [&_blockquote]:pl-4',
  '[&_:not(pre)>code]:bg-desk [&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.85em]',
  '[&_pre]:bg-desk [&_pre]:rounded-surface [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:p-4 [&_pre]:font-mono [&_pre]:text-[13px] [&_pre]:leading-relaxed',
  '[&_a[rel]]:cursor-pointer [&_a[rel]]:decoration-foreground/40 [&_a[rel]]:underline [&_a[rel]]:underline-offset-4 [&_a[rel]:hover]:decoration-foreground [&_hr]:border-base [&_hr]:my-5',
  "pointer-coarse:[&_hr]:relative pointer-coarse:[&_hr]:overflow-visible pointer-coarse:[&_hr]:before:absolute pointer-coarse:[&_hr]:before:inset-x-0 pointer-coarse:[&_hr]:before:-inset-y-5 pointer-coarse:[&_hr]:before:content-['']",
  '[&_hr.ProseMirror-selectednode]:outline-ring [&_hr.ProseMirror-selectednode]:outline-2 [&_hr.ProseMirror-selectednode]:outline-offset-4'
)
const TABLES = cn(
  '[&_.tableWrapper]:my-3 [&_.tableWrapper]:overflow-x-auto [&_table]:w-full! [&_table]:border-collapse [&_table]:text-sm',
  '[&_:is(td,th)]:border-base [&_:is(td,th)]:relative [&_:is(td,th)]:min-w-24 [&_:is(td,th)]:border [&_:is(td,th)]:px-2.5 [&_:is(td,th)]:py-1.5 [&_:is(td,th)]:text-left [&_:is(td,th)]:align-top [&_:is(td,th)>p]:my-0',
  '[&_th]:bg-desk [&_th]:font-medium [&_.selectedCell]:bg-hover'
)
const LAYOUT = cn(
  '[&_[data-page-element=columns]]:my-2 [&_[data-page-element=columns]]:grid [&_[data-page-element=columns]]:auto-cols-fr [&_[data-page-element=columns]]:gap-6 @2xl/page:[&_[data-page-element=columns]]:grid-flow-col',
  '[&_[data-page-element=column]]:min-w-0 [&_[data-page-element=toggleSummary]]:min-h-7 [&_[data-page-element=toggleSummary]]:font-medium'
)
const CHANGES = cn(
  '[&_.page-block-new]:bg-success-subtle [&_.page-block-new]:rounded-control [&_.page-block-new>[data-node-view-wrapper]]:bg-success-subtle',
  '[&_.page-block-gone]:text-muted-foreground [&_.page-block-gone]:my-1.5 [&_.page-block-gone]:block [&_.page-block-gone]:whitespace-pre-wrap [&_.page-block-gone]:select-none'
)

const SELECTED = cn(
  '[&_.page-block-selected]:relative [&_.page-block-selected]:scroll-my-16 [&_.page-block-selected]:after:pointer-events-none [&_.page-block-selected]:after:absolute [&_.page-block-selected]:after:-inset-0.5',
  "[&_.page-block-selected]:after:rounded-control [&_.page-block-selected]:after:bg-foreground/10 [&_.page-block-selected]:after:content-['']",
  '[&_hr.page-block-selected]:overflow-visible [&_hr.page-block-selected]:after:-inset-y-2'
)

const PASSAGES = cn(
  '[&_.page-passage]:bg-foreground/12 [&_.page-passage-closed]:bg-foreground/5 [&_:is(.page-passage-open,.page-passage-cited)]:bg-foreground/22',
  '[&_:is(.page-passage,.page-passage-closed,.page-passage-open)]:cursor-pointer',
  '[&_.page-selection]:bg-primary/22'
)

export const PAGE_TYPOGRAPHY = cn('text-foreground text-answer break-words', HEADINGS, TEXT, LISTS, CHECKBOXES, TABLES, LAYOUT)
export const PAGE_SURFACE = cn('relative min-h-[40svh] pb-32 outline-none!', PAGE_TYPOGRAPHY, PLACEHOLDER, CHANGES, SELECTED, PASSAGES)
export const PAGE_GUTTER = 'px-4 @2xl/page:px-16'
export const PAGE_TITLE = 'text-foreground w-full bg-transparent text-3xl leading-tight font-medium break-words hyphens-auto [hyphenate-limit-chars:10_4_4]'
