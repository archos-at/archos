'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { ChevronRight, FileCode2, FileText, Folder, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { cn } from '@/lib/utils'
import { SKILL_MD, type TreeNode } from './skill-folder'

interface SkillFolderTreeProps {
  nodes: TreeNode[]
  selected: string
  problemPaths: ReadonlySet<string>
  canEdit: boolean
  onSelect: (path: string) => void
  onAdd: (folder: string) => void
  onRename: (path: string) => void
  onDelete: (path: string) => void
}

const ROW = 'group/row flex min-h-8 items-center gap-1 rounded-sm pr-1 text-sm'

export function SkillFolderTree(props: SkillFolderTreeProps): JSX.Element {
  const t = useTranslations(platformCopy)
  return (
    <nav aria-label={t('skills.page.files')} data-testid="skill-folder-tree">
      <ul role="tree" className="flex flex-col gap-px">
        {props.nodes.map((node) => (
          <TreeRow key={node.path} node={node} depth={0} {...props} />
        ))}
      </ul>
    </nav>
  )
}

function TreeRow({ node, depth, ...props }: SkillFolderTreeProps & { node: TreeNode; depth: number }): JSX.Element {
  const t = useTranslations(platformCopy)
  const [open, setOpen] = useState(true)
  const indent = { paddingLeft: `${depth * 16 + 4}px` }

  if (node.type === 'folder') {
    return (
      <Collapsible asChild open={open}>
        <li role="treeitem" aria-expanded={open} aria-selected={false}>
          <div className={cn(ROW, 'hover:bg-hover')} style={indent}>
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
              data-testid={`skill-folder-toggle-${node.path}`}
              onClick={() => setOpen((value) => !value)}
              aria-label={t(open ? 'skills.page.collapse' : 'skills.page.expand', { folder: node.path })}
            >
              <ChevronRight
                aria-hidden
                className={cn(
                  'text-muted-foreground size-3.5 shrink-0 transition-transform duration-quick motion-reduce:transition-none',
                  open && 'rotate-90'
                )}
              />
              <Folder aria-hidden className="text-muted-foreground size-4 shrink-0" />
              <span className="truncate font-medium">{node.name}/</span>
            </button>
            {props.canEdit ? (
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground size-7"
                data-testid={`skill-folder-add-${node.path}`}
                onClick={() => props.onAdd(`${node.path}/`)}
                aria-label={t('skills.page.addFileIn', { folder: `${node.path}/` })}
              >
                <Plus aria-hidden className="size-3.5" />
              </Button>
            ) : null}
          </div>
          <CollapsibleContent>
            <ul role="group" className="flex flex-col gap-px">
              {node.children.map((child) => (
                <TreeRow key={child.path} node={child} depth={depth + 1} {...props} />
              ))}
            </ul>
          </CollapsibleContent>
        </li>
      </Collapsible>
    )
  }

  const selected = node.path === props.selected
  const flagged = props.problemPaths.has(node.path)
  const Icon = node.path.startsWith('scripts/') ? FileCode2 : FileText
  return (
    <li role="treeitem" aria-selected={selected} data-testid={`skill-file-${node.path}`}>
      <div className={cn(ROW, selected ? 'bg-selected' : 'hover:bg-hover')} style={indent}>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1 pl-5 text-left"
          data-testid={`skill-file-open-${node.path}`}
          onClick={() => props.onSelect(node.path)}
          aria-current={selected ? 'true' : undefined}
        >
          <Icon aria-hidden className="text-muted-foreground size-4 shrink-0" />
          <span className={cn('text-name truncate font-mono', flagged && 'text-error')}>{node.name}</span>
          {flagged ? (
            <span className="bg-danger ml-auto size-2.5 shrink-0 rounded-full" aria-label={t('skills.page.fileHasProblems')} />
          ) : null}
        </button>
        {props.canEdit && node.path !== SKILL_MD ? (
          <ActionMenu
            mode="dropdown"
            entries={[
              { type: 'item', id: 'rename', label: t('skills.page.rename'), icon: Pencil, onSelect: () => props.onRename(node.path) },
              {
                type: 'item',
                id: 'delete',
                label: t('skills.page.deleteFile'),
                icon: Trash2,
                variant: 'destructive',
                onSelect: () => props.onDelete(node.path),
              },
            ]}
            trigger={
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground size-7"
                data-testid={`skill-file-actions-${node.path}`}
                aria-label={t('skills.page.fileActions', { path: node.path })}
              >
                <MoreHorizontal aria-hidden className="size-3.5" />
              </Button>
            }
          />
        ) : null}
      </div>
    </li>
  )
}
