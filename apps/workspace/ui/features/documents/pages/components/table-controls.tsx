'use client'

import { useLayoutEffect, useState, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { TableMap } from '@tiptap/pm/tables'
import { useEditorState } from '@tiptap/react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from '@/components/ui/menu'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'

const ALIGNMENTS = ['left', 'center', 'right'] as const

function cellAt(editor: Editor): { table: number; cell: number; align: string } | null {
  const { $from } = editor.state.selection
  let cell: number | null = null
  let align = 'left'
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth)
    if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
      cell = $from.before(depth)
      align = String(node.attrs.align ?? 'left')
    }
    if (node.type.name === 'table') return cell === null ? null : { table: $from.before(depth), cell, align }
  }
  return null
}

function alignColumn(editor: Editor, align: string): void {
  const place = cellAt(editor)
  if (!place) return
  editor.commands.command(({ tr }) => {
    const table = tr.doc.nodeAt(place.table)
    if (!table) return false
    const map = TableMap.get(table)
    const start = place.table + 1
    const { left } = map.findCell(place.cell - start)
    for (const at of map.cellsInRect({ left, right: left + 1, top: 0, bottom: map.height })) tr.setNodeAttribute(start + at, 'align', align === 'left' ? null : align)
    return true
  })
}

export function TableControls({ editor }: { editor: Editor }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const place = useEditorState({ editor, selector: ({ editor: current }) => (current.isEditable && current.isActive('table') ? cellAt(current) : null) })
  const [spot, setSpot] = useState<{ top: number; left: number } | null>(null)
  useLayoutEffect(() => {
    if (!place) return setSpot(null)
    const element = editor.view.nodeDOM(place.cell)
    const frame = editor.view.dom.parentElement
    if (!(element instanceof HTMLElement) || !frame) return setSpot(null)
    const box = element.getBoundingClientRect()
    const outer = frame.getBoundingClientRect()
    setSpot({ top: box.top - outer.top + 4, left: Math.min(box.right, outer.right - 8) - outer.left - 28 })
  }, [editor, place])
  if (!place || !spot) return null
  const run = (command: 'addRowBefore' | 'addRowAfter' | 'addColumnBefore' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn' | 'deleteTable') => () => {
    editor.chain().focus()[command]().run()
  }
  return (
    <div className="absolute z-10" style={spot}>
      <Menu>
        <MenuTrigger
          render={<Button type="button" variant="secondary" size="icon" data-attr="page-table-menu" className="size-6 pointer-coarse:size-11 [&_svg]:size-3.5" />}
          aria-label={t('table.menu')}
          title={t('table.menu')}
          data-testid="page-table-menu"
        >
          <Ellipsis aria-hidden />
        </MenuTrigger>
        <MenuContent align="end" aria-label={t('table.menu')} finalFocus={() => editor.view.dom}>
          <MenuItem data-attr="page-table-change" onSelect={run('addRowBefore')}>{t('table.rowAbove')}</MenuItem>
          <MenuItem data-attr="page-table-change" onSelect={run('addRowAfter')}>{t('table.rowBelow')}</MenuItem>
          <MenuItem data-attr="page-table-change" onSelect={run('addColumnBefore')}>{t('table.columnLeft')}</MenuItem>
          <MenuItem data-attr="page-table-change" onSelect={run('addColumnAfter')}>{t('table.columnRight')}</MenuItem>
          <MenuSeparator />
          <MenuRadioGroup value={place.align} aria-label={t('table.align')} onValueChange={(align) => alignColumn(editor, String(align))}>
            {ALIGNMENTS.map((align) => (
              <MenuRadioItem key={align} value={align} data-attr="page-table-align">
                {t(`table.${align}`)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuItem data-attr="page-table-change" onSelect={run('deleteRow')}>{t('table.deleteRow')}</MenuItem>
          <MenuItem data-attr="page-table-change" onSelect={run('deleteColumn')}>{t('table.deleteColumn')}</MenuItem>
          <MenuItem destructive data-attr="page-table-change" onSelect={run('deleteTable')}>
            {t('table.deleteTable')}
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  )
}
