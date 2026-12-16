import { BoxSelect, Crosshair, EyeOff, Home, Info, Layers, MessageSquare, Ruler, Scan, ListChecks, Scissors, Trash2 } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import type { Translator } from '@/i18n'
import type { ViewerContextTarget } from '../components/ifc-viewer-canvas-contract'
import type { BimViewerElement } from './model-index'
import type { ModelViewState } from './model-view-state'
import { humaniseIfcType } from './stage-model'

const REVIT_NAME = /^([^:]+):(.+):\d+$/

/** A name as a reader says it: Revit's `Family:Type:ElementId` loses its id and a family that repeats as its type. */
export function readableElementName(name: string | null | undefined): string | null {
  const trimmed = name?.trim()
  if (!trimmed) return null
  const revit = REVIT_NAME.exec(trimmed)
  if (!revit) return trimmed
  const family = revit[1].trim()
  const type = revit[2].trim()
  return family === type ? family : `${family}: ${type}`
}

export function elementName(element: Pick<BimViewerElement, 'name' | 'ifcType'>): string {
  return readableElementName(element.name) ?? humaniseIfcType(element.ifcType)
}

export interface ModelMenuState {
  view: ModelViewState
  measurements: number
  edited: boolean
  isolatedAlone: number | null
  section: boolean
  boxed?: number | null
  classmates: { label: string; count: number; expressIds: readonly number[] } | null
}

export interface ModelMenuActions {
  properties: () => void
  ask: (() => void) | null
  focus: () => void
  isolate: (expressId: number) => void
  selectMany: (expressIds: readonly number[]) => void
  hide: (expressId: number) => void
  box: (expressId: number) => void
  removeBox: () => void
  cutAt: (atMetres: number) => void
  stopMeasuring: () => void
  clearMeasurements: () => void
  showEverything: () => void
  removeSection: () => void
  fit: () => void
}

const SEPARATOR: ActionMenuEntry = { type: 'separator' }

/** The model's context menu: what the reader can do at the place they pointed, then with the whole view. */
export function modelMenuEntries(
  state: ModelMenuState,
  target: ViewerContextTarget | null,
  actions: ModelMenuActions,
  t: Translator
): ActionMenuEntry[] {
  if (state.view.tool === 'measure') {
    return [
      { type: 'item', id: 'measure-stop', label: t('menu.stopMeasuring'), icon: Ruler, onSelect: actions.stopMeasuring },
      ...(state.measurements > 0
        ? [{ type: 'item', id: 'measure-clear', label: t('viewer.measure.clear'), icon: Trash2, onSelect: actions.clearMeasurements } as const]
        : []),
    ]
  }

  const element = target?.element ?? null
  const atMetres = target?.atMetres ?? null
  const here: ActionMenuEntry[] = element
    ? [
        { type: 'label', label: [elementName(element), element.storeyName].filter(Boolean).join(' · ') },
        { type: 'item', id: 'properties', label: t('view.properties'), icon: Info, movesFocus: true, onSelect: actions.properties },
        ...(actions.ask
          ? [{ type: 'item', id: 'ask', label: t('view.ask'), icon: MessageSquare, movesFocus: true, onSelect: actions.ask } as const]
          : []),
        SEPARATOR,
        { type: 'item', id: 'focus', label: t('menu.focus'), icon: Crosshair, onSelect: actions.focus },
        {
          type: 'item',
          id: 'isolate',
          label: state.isolatedAlone === element.expressId ? t('menu.unisolate') : t('stage.selection.isolate'),
          icon: Scan,
          onSelect: () => actions.isolate(element.expressId),
        },
        ...(state.classmates
          ? [
              {
                type: 'item',
                id: 'select-class',
                label: t('menu.selectClass', { class: state.classmates.label, count: state.classmates.count }),
                icon: ListChecks,
                onSelect: () => state.classmates && actions.selectMany(state.classmates.expressIds),
              } as const,
            ]
          : []),
        {
          type: 'item',
          id: 'box',
          label: state.boxed === element.expressId ? t('menu.removeBox') : t('menu.box'),
          icon: BoxSelect,
          onSelect: () => actions.box(element.expressId),
        },
        { type: 'item', id: 'hide', label: t('stage.selection.hide'), icon: EyeOff, onSelect: () => actions.hide(element.expressId) },
      ]
    : []
  const cut: ActionMenuEntry[] =
    atMetres === null ? [] : [{ type: 'item', id: 'cut', label: t('menu.cutHere'), icon: Scissors, onSelect: () => actions.cutAt(atMetres) }]
  const view: ActionMenuEntry[] = [
    ...(state.edited
      ? [{ type: 'item', id: 'show-everything', label: t('stage.showEverything'), icon: Layers, onSelect: actions.showEverything } as const]
      : []),
    ...(state.boxed != null && state.boxed !== element?.expressId
      ? [{ type: 'item', id: 'remove-box', label: t('menu.removeBox'), icon: BoxSelect, onSelect: actions.removeBox } as const]
      : []),
    ...(state.section
      ? [{ type: 'item', id: 'remove-section', label: t('menu.removeSection'), icon: Scissors, onSelect: actions.removeSection } as const]
      : []),
    { type: 'item', id: 'fit', label: t('stage.home'), icon: Home, onSelect: actions.fit },
  ]
  return [...here, ...cut, ...(here.length > 0 || cut.length > 0 ? [SEPARATOR] : []), ...view]
}
