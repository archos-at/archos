'use client'

import * as React from 'react'
import { Keyboard } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Item, ItemActions, ItemContent, ItemList, ItemMedia, ItemTitle } from '@/components/ui/item'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { navCopy } from '@/i18n/namespaces/nav'
import { shortcutsCopy } from '@/i18n/namespaces/shortcuts'
import { ShortcutKeys, useModifierLabel } from './shortcut-keys'
import {
  shortcutSections,
  type ShortcutFlags,
  type ShortcutRow,
  type ShortcutSection,
} from './shortcuts'

function splitColumns(sections: ShortcutSection[]): [ShortcutSection[], ShortcutSection[]] {
  const columns: [ShortcutSection[], ShortcutSection[]] = [[], []]
  const weights = [0, 0]
  for (const section of sections) {
    const index = weights[0] <= weights[1] ? 0 : 1
    columns[index].push(section)
    weights[index] += section.rows.length + 1
  }
  return columns
}

function useLabelResolver(): (label: ShortcutRow['label']) => string {
  const tNav = useTranslations(navCopy)
  const tCollab = useTranslations(collaborationCopy)
  const tItems = useTranslations(shortcutsCopy, 'cheatsheet.items')

  return React.useCallback(
    (label) => {
      if (label.namespace === 'nav') return tNav(label.key)
      if (label.namespace === 'collaboration') return tCollab(label.key)
      return tItems(label.key)
    },
    [tNav, tCollab, tItems],
  )
}

function Row({ row, mod, label }: { row: ShortcutRow; mod: string; label: string }) {
  const Icon = row.icon

  return (
    <Item data-shortcut={row.id} className="px-3.5 py-2.5">
      <ItemMedia className="size-4">
        <Icon className="size-4 text-muted-foreground" aria-hidden />
      </ItemMedia>
      <ItemContent>
        {/* Wraps rather than truncates: an abbreviated label in a reference
            sheet defeats the sheet. The keys keep their width (`shrink-0`), so
            a long label costs a second line, never a hidden binding. */}
        <ItemTitle className="overflow-visible whitespace-normal">{label}</ItemTitle>
      </ItemContent>
      <ItemActions>
        <ShortcutKeys segments={row.keys} mod={mod} />
      </ItemActions>
    </Item>
  )
}

export interface ShortcutsCheatsheetProps extends ShortcutFlags {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ShortcutsCheatsheet({
  open,
  onOpenChange,
  canViewOrganization = false,
  showKnowledge = false,
  showAutomation = false,
  canAccessOfficeShelf = false,
  canAccessOfficeStandards = false,
  canCollaborate = false,
  canAccessInbox = false,
  inboundMail = false,
}: ShortcutsCheatsheetProps) {
  const t = useTranslations(shortcutsCopy, 'cheatsheet')
  const tGroups = useTranslations(shortcutsCopy, 'cheatsheet.groups')
  const resolveLabel = useLabelResolver()
  const mod = useModifierLabel()

  const sections = React.useMemo(
    () =>
      shortcutSections({
        canViewOrganization,
        showKnowledge,
        showAutomation,
        canAccessOfficeShelf,
        canAccessOfficeStandards,
        canCollaborate,
        canAccessInbox,
        inboundMail,
      }),
    [canViewOrganization, showKnowledge, showAutomation, canAccessOfficeShelf, canAccessOfficeStandards, canCollaborate, canAccessInbox, inboundMail],
  )
  const columns = React.useMemo(() => splitColumns(sections), [sections])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* `instant`: summoned by `?` from the keyboard, so it appears in the
          frame the key lands, like the palette. */}
      <DialogContent instant className="gap-0 overflow-visible p-0 sm:max-w-4xl">
        {/* Clip the body to the dialog radius; keep overflow off the dialog
            itself so the close control's focus ring is a full ring, not a
            clipped top-right border. */}
        <div className="overflow-hidden rounded-[inherit]">
          {/* Header band — the raised icon disc is the house treatment for a
              surface that opens on its own (see EmptyState). */}
          <DialogHeader className="flex-row items-start gap-3.5 space-y-0 px-6 pt-6 pb-5 text-left">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-control border border-border bg-surface-raised"
              aria-hidden
            >
              <Keyboard className="size-4.5 text-muted-foreground" />
            </span>
            <div className="min-w-0 space-y-1">
              <DialogTitle>{t('title')}</DialogTitle>
              <DialogDescription>{t('description')}</DialogDescription>
            </div>
          </DialogHeader>

          {/* Body — two balanced columns on desktop, one stack on mobile. The
              whole set fits without scrolling at normal window heights; the
              scroll fade is there for short viewports only. */}
          <div
            role="region"
            aria-label={t('title')}
            tabIndex={0}
            data-focus-inset
            className="scroll-fade-bottom max-h-[min(70dvh,38rem)] overflow-y-auto px-6 pb-6"
          >
            <div className="grid items-start gap-x-5 gap-y-5 sm:grid-cols-2">
              {columns.map((column, index) => (
                <div key={index} className="space-y-5">
                  {column.map((section) => (
                    <section key={section.id} data-shortcut-group={section.id}>
                      <SectionLabel as="h3" className="mb-2">
                        {tGroups(section.i18nKey)}
                      </SectionLabel>
                      <ItemList className="rounded-surface bg-card">
                        {section.rows.map((row) => (
                          <Row key={row.id} row={row} mod={mod} label={resolveLabel(row.label)} />
                        ))}
                      </ItemList>
                      {section.note && (
                        <p className="mt-2 px-0.5 text-xs text-muted-foreground">
                          {t('projectScopeNote')}
                        </p>
                      )}
                    </section>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Footer band — sits OUTSIDE the faded scroll region so the way to
              turn the feature off never dissolves into the edge. */}
          <div className="border-t border-border bg-surface-sunken px-6 py-3.5">
            <p className="text-xs text-muted-foreground">{t('disableHint')}</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
