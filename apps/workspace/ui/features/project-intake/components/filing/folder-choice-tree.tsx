'use client'

import type { CSSProperties, JSX, ReactNode } from 'react'
import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, FileText, Folder } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { FileKind } from '@/components/ui/file-figure'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useLocale, useTranslations } from '@/i18n'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ExclusionReason } from './default-exclusions'
import { FilingCard } from './filing-atoms'
import { folderState, type ChoiceSummary, type ChosenTree, type ExcludedFolders, type FolderNode, type TreeFile } from './folder-tree'

export interface FolderChoiceTreeProps {
  tree: ChosenTree
  excluded: ExcludedFolders
  proposed: ReadonlyMap<string, ExclusionReason>
  heldIn: ReadonlyMap<string, number>
  summary: ChoiceSummary
  onToggle: (path: string) => void
}

function headOf(tree: ChosenTree): FolderNode | null {
  const [only] = tree.root.children
  return tree.root.children.length === 1 && only && tree.root.ownFiles === 0 ? only : null
}

function visibleRows(node: FolderNode, open: ReadonlySet<string>): FolderNode[] {
  return node.children.flatMap((child) => [child, ...(open.has(child.path) ? visibleRows(child, open) : [])])
}

const indent = (level: number): CSSProperties => ({ paddingInlineStart: `${14 + Math.max(0, level - 1) * 24}px` })

const ROW = 'border-border/60 flex min-h-11 items-center gap-2.5 border-t pr-5 text-[15px]'

const SHOWN_FILES = 50

function filesByFolder(tree: ChosenTree): Map<string, TreeFile[]> {
  const byFolder = new Map<string, TreeFile[]>()
  for (const entry of tree.files) {
    const known = byFolder.get(entry.folder)
    if (known) known.push(entry)
    else byFolder.set(entry.folder, [entry])
  }
  return byFolder
}

export function FolderChoiceTree({ tree, excluded, proposed, heldIn, summary, onToggle }: FolderChoiceTreeProps): JSX.Element {
  const t = useTranslations(intakeFilingStepCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const files = useMemo(() => filesByFolder(tree), [tree])
  const flip = (path: string): void =>
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(path)) next.add(path)
      return next
    })

  const head = headOf(tree)
  const top = head ?? tree.root
  const rows = visibleRows(top, open)
  const levelOf = (node: FolderNode): number => node.depth - top.depth
  const headState = head ? folderState(excluded, head.path) : null
  const measured = proposed.size === 0 && heldIn.size === 0
  const largest = Math.max(1, ...top.children.map((node) => node.size))

  return (
    <FilingCard aria-label={t('tree.label')} data-testid="filing-choice" className="overflow-hidden">
      <div className={cn(ROW, 'min-h-[52px] gap-3 border-t-0 pl-[18px] text-base font-medium')}>
        {head && headState ? (
          <Checkbox
            checked={headState === 'in' ? true : headState === 'partial' ? 'indeterminate' : false}
            onCheckedChange={() => onToggle(head.path)}
            aria-label={t('tree.include', { name: head.name })}
          />
        ) : null}
        <Folder className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
        <MiddleTruncate text={head?.name ?? t('tree.allChosen')} />
        <Meta className="ml-auto pl-2">
          {t('tree.chosenOf', {
            files: summary.files.toLocaleString(locale),
            total: summary.totalFiles.toLocaleString(locale),
            size: formatBytes(summary.size, locale),
          })}
        </Meta>
      </div>
      <ul data-testid="filing-tree">
        {rows.map((node) => {
          const state = folderState(excluded, node.path)
          const reason = proposed.get(node.path)
          const held = state === 'out' ? 0 : (heldIn.get(node.path) ?? 0)
          const isOpen = open.has(node.path)
          const own = files.get(node.path) ?? []
          return (
            <Fragment key={node.path}>
              <li
                className={cn(ROW, state === 'out' && 'text-muted-foreground')}
                style={indent(levelOf(node))}
                data-testid="filing-tree-row"
                data-path={node.path}
                data-state={state}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground touch-target size-6 shrink-0 pointer-coarse:size-6 pointer-coarse:min-w-6"
                  aria-expanded={isOpen}
                  aria-label={t(isOpen ? 'tree.collapse' : 'tree.expand', { name: node.name })}
                  onClick={() => flip(node.path)}
                >
                  {isOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </Button>
                <Checkbox
                  checked={state === 'in' ? true : state === 'partial' ? 'indeterminate' : false}
                  onCheckedChange={() => onToggle(node.path)}
                  aria-label={t('tree.include', { name: node.name })}
                />
                <MiddleTruncate text={node.name} />
                <span className="ml-auto flex shrink-0 items-center gap-3 pl-2">
                  {reason && (
                    <Badge variant="outline" className="rounded-control font-normal max-sm:hidden">
                      {t(`tree.reasons.${reason}`)}
                    </Badge>
                  )}
                  {held > 0 && (
                    <Badge variant="warning" className="rounded-control">
                      {t('tree.held', { count: held })}
                    </Badge>
                  )}
                  {measured && levelOf(node) === 1 && (
                    <span aria-hidden className="bg-foreground/10 h-1 w-24 overflow-hidden rounded-full max-lg:hidden">
                      <span className="bg-muted-foreground block h-full rounded-full" style={{ width: `${Math.max(4, (node.size / largest) * 100)}%` }} />
                    </span>
                  )}
                  <Meta className={measured ? 'min-w-32 text-right' : undefined}>
                    {state === 'out'
                      ? t('tree.held', { count: node.fileCount })
                      : t(measured ? 'tree.metaFiles' : 'tree.meta', { count: node.fileCount, size: formatBytes(node.size, locale) })}
                  </Meta>
                </span>
              </li>
              {isOpen &&
                own.slice(0, SHOWN_FILES).map((entry) => (
                  <li
                    key={entry.path}
                    className="text-muted-foreground flex min-h-9 items-center gap-2.5 pr-5 text-sm"
                    style={{ paddingInlineStart: `${76 + Math.max(0, levelOf(node) - 1) * 24}px` }}
                    data-testid="filing-tree-file"
                  >
                    <FileKind name={entry.file.name} />
                    <MiddleTruncate text={entry.file.name} />
                    <Meta className="ml-auto">{formatBytes(entry.file.size, locale)}</Meta>
                  </li>
                ))}
              {isOpen && own.length > SHOWN_FILES && (
                <li className="text-muted-foreground flex min-h-9 items-center text-sm" style={{ paddingInlineStart: `${76 + Math.max(0, levelOf(node) - 1) * 24}px` }}>
                  {t('tree.moreFiles', { count: own.length - SHOWN_FILES })}
                </li>
              )}
            </Fragment>
          )
        })}
        {tree.root.ownFiles > 0 && (
          <li className={ROW} style={indent(1)} data-testid="filing-tree-loose">
            <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{t('tree.looseFiles')}</span>
            <Meta className="ml-auto">{tree.root.ownFiles}</Meta>
          </li>
        )}
      </ul>
    </FilingCard>
  )
}

function Meta({ className, children }: { className?: string; children: ReactNode }): JSX.Element {
  return <span className={cn('text-muted-foreground shrink-0 text-sm font-normal tabular-nums', className)}>{children}</span>
}
