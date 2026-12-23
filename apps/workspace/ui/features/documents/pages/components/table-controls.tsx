'use client'

import { useEffect, useLayoutEffect, useState, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger } from '@/components/ui/menu'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { ALIGNMENTS, alignColumn, cellAt, changeTable, insertRow, setWidths, type CellPlace } from '../lib/table-moves'
import { widenColumn } from '../lib/table-places'

interface Spot {
  readonly top: number
  readonly left: number
}

const INSET = 4
const ROOM = 28

function currentCell(editor: Editor): HTMLElement | null {
  const place = cellAt(editor.state)
  const cell = place && editor.view.nodeDOM(place.cell)
  return cell instanceof HTMLElement ? cell : null
}

function spotOf(editor: Editor, cell: HTMLElement): Spot | null {
  const wrapper = cell.closest('.tableWrapper')
  const frame = editor.view.dom.parentElement
  if (!wrapper || !frame) return null
  const [box, shown, outer] = [cell.getBoundingClientRect(), wrapper.getBoundingClientRect(), frame.getBoundingClientRect()]
  const right = Math.min(box.right, shown.right)
  return right - ROOM < shown.left ? null : { top: box.top - outer.top + INSET, left: right - outer.left - INSET }
}

function useCellSpot(editor: Editor, isInTable: boolean): Spot | null {
  const [spot, setSpot] = useState<Spot | null>(null)
  useLayoutEffect(() => {
    if (!isInTable) return setSpot(null)
    const page = editor.view.dom
    const watcher = new ResizeObserver(() => measure())
    let watched: HTMLElement | null = null
    const measure = (): void => {
      const cell = currentCell(editor)
      if (cell !== watched) {
        if (watched) watcher.unobserve(watched)
        if (cell) watcher.observe(cell)
        watched = cell
      }
      const next = cell && spotOf(editor, cell)
      setSpot((shown) => (shown?.top === next?.top && shown?.left === next?.left ? shown : next))
    }
    watcher.observe(page)
    measure()
    page.addEventListener('scroll', measure, true)
    editor.on('transaction', measure)
    return () => {
      watcher.disconnect()
      page.removeEventListener('scroll', measure, true)
      editor.off('transaction', measure)
    }
  }, [editor, isInTable])
  return spot
}

function useWasEntered(editor: Editor): boolean {
  const [wasEntered, setWasEntered] = useState(editor.isFocused)
  useEffect(() => {
    const enter = (): void => setWasEntered(true)
    editor.on('focus', enter)
    return () => void editor.off('focus', enter)
  }, [editor])
  return wasEntered
}

export function TableControls({ editor }: { editor: Editor }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const place = useEditorState({ editor, selector: ({ editor: current }): CellPlace | null => (current.isEditable ? cellAt(current.state) : null) })
  const wasEntered = useWasEntered(editor)
  const spot = useCellSpot(editor, place !== null && wasEntered)
  if (!place || !spot) return null
  const run = (command: 'addColumnBefore' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn' | 'deleteTable') => () => {
    editor.chain().focus()[command]().run()
  }
  const addRow = (row: number) => () => changeTable(editor, (tr) => insertRow(tr, place.table, row))
  return (
    <div className="absolute z-10 -translate-x-full" style={spot}>
      <Menu>
        <MenuTrigger
          render={<Button type="button" variant="secondary" size="icon" data-attr="page-table-menu" className="touch-target size-6 pointer-coarse:size-6 pointer-coarse:min-w-6 [&_svg]:size-3.5" />}
          aria-label={t('table.menu')}
          title={t('table.menu')}
          data-testid="page-table-menu"
        >
          <Ellipsis aria-hidden />
        </MenuTrigger>
        <MenuContent align="end" aria-label={t('table.menu')} finalFocus={() => editor.view.dom}>
          <MenuItem data-attr="page-table-change" onSelect={addRow(place.row)}>{t('table.rowAbove')}</MenuItem>
          <MenuItem data-attr="page-table-change" onSelect={addRow(place.row + 1)}>{t('table.rowBelow')}</MenuItem>
          <MenuItem data-attr="page-table-change" onSelect={run('addColumnBefore')}>{t('table.columnLeft')}</MenuItem>
          <MenuItem data-attr="page-table-change" onSelect={run('addColumnAfter')}>{t('table.columnRight')}</MenuItem>
          <MenuSeparator />
          <MenuRadioGroup value={place.align} aria-label={t('table.align')} onValueChange={(align) => changeTable(editor, (tr) => alignColumn(tr, place.table, place.column, String(align)))}>
            {ALIGNMENTS.map((align) => (
              <MenuRadioItem key={align} value={align} data-attr="page-table-align">
                {t(`table.${align}`)}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          {place.columns > 1 && (
            <MenuSub>
              <MenuSubTrigger>{t('table.width')}</MenuSubTrigger>
              <MenuSubContent>
                <MenuItem data-attr="page-table-change" onSelect={() => widenColumn(editor, place, 1)}>{t('table.wider')}</MenuItem>
                <MenuItem data-attr="page-table-change" onSelect={() => widenColumn(editor, place, -1)}>{t('table.narrower')}</MenuItem>
                <MenuItem data-attr="page-table-change" disabled={!place.hasWidths} onSelect={() => changeTable(editor, (tr) => setWidths(tr, place.table, null))}>
                  {t('table.widthsAuto')}
                </MenuItem>
              </MenuSubContent>
            </MenuSub>
          )}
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
