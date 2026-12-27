import type { Extensions } from '@tiptap/core'
import { Placeholder } from '@tiptap/extensions'
import { TableRow } from '@tiptap/extension-table'
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { ComponentType } from 'react'
import { CalloutBlock } from '../blocks/callout-block'
import { FileBlock, PageCardBlock } from '../blocks/card-blocks'
import { CitationElement } from '../blocks/citation-element'
import { CodeBlock } from '../blocks/code-block'
import { ContentsBlock } from '../blocks/contents-block'
import { ImageBlock } from '../blocks/image-block'
import { DocumentLinkElement, InlineMathElement, PersonElement, RawInlineElement } from '../blocks/inline-elements'
import { OfficeBlock as OfficeBlockView } from '../blocks/office-block'
import { OpenPointsBlock } from '../blocks/open-points-block'
import { SourceBlock } from '../blocks/source-block'
import { ToggleBlock } from '../blocks/toggle-block'
import { ArrowWays } from './arrow-ways'
import { BlockKeys } from './block-keys'
import { CaretAfterRedo } from './caret-after-redo'
import { ChangedBlocks } from './changed-blocks'
import { CitationNumbering } from './citation-numbers'
import { OfferedMenus } from './offered-menu'
import { OpenToggles, type ToggleMemory } from './open-toggles'
import { PageClipboard } from './page-clipboard'
import { PageHistory } from './page-history'
import { KeptSelection } from './kept-selection'
import { LineJoins, PlainTextFirst } from './line-keys'
import { NeighbourLists } from './neighbour-lists'
import { PageKeys } from './page-keys'
import { Passages } from './page-passages'
import { OpenSketches } from './open-sketch'
import { PageUploads, type FileHost } from './page-uploads'
import { PageTaskBox } from './task-boxes'
import { TabInText } from './text-tabs'
import { StarterInText, type StarterMoves } from './starter-in-text'
import { TitleRestInText, type TitleRestMoves } from './title-rest'
import { TYPED_MARKS } from './typed-marks'
import { TypedShortcuts } from './typed-shortcuts'
import {
  Callout,
  Citation,
  Column,
  Columns,
  Contents,
  DocumentLink,
  FileCardNode,
  InlineMath,
  OfficeBlock,
  OpenPoints,
  PageCardNode,
  PageCode,
  PageCodeBlock,
  PageImage,
  PageQuote,
  PageTable,
  PageTableCell,
  PageTableHeader,
  PageTaskList,
  Person,
  RawInline,
  Source,
  Toggle,
  ToggleSummary,
  pageStarterKit,
} from './page-schema'

export type PlaceholderKind = 'page' | 'line' | 'heading' | 'toggle'

const nameOf = (type: string, empty: boolean): PlaceholderKind => (type === 'heading' ? 'heading' : type === 'toggleSummary' ? 'toggle' : empty ? 'page' : 'line')

const withView = <Extended extends { extend: (config: object) => unknown }>(node: Extended, view: ComponentType<ReactNodeViewProps>, as?: string): Extended =>
  node.extend({ addNodeView: () => ReactNodeViewRenderer<HTMLElement>(view, as ? { as } : {}) }) as Extended

export function pageExtensions({
  placeholder,
  taskLabel,
  openBlockMenu,
  files,
  onPicturesLeftOut,
  titleRest,
  starter,
  toggleMemory,
}: {
  placeholder: (kind: PlaceholderKind) => string
  taskLabel: (text: string) => string
  openBlockMenu: () => boolean
  files?: FileHost
  onPicturesLeftOut?: (count: number) => void
  titleRest?: TitleRestMoves
  starter?: StarterMoves
  toggleMemory?: ToggleMemory
}): Extensions {
  return [
    pageStarterKit,
    ...TYPED_MARKS,
    PageQuote,
    PageCode,
    PageCodeBlock.extend({ addNodeView: () => ReactNodeViewRenderer(CodeBlock, { contentDOMElementTag: 'code' }) }),
    PageTaskList,
    PageTaskBox.configure({ nested: true, a11y: { checkboxLabel: (node) => taskLabel(node.firstChild?.textContent ?? '') } }),
    PageTable,
    TableRow,
    PageTableHeader,
    PageTableCell,
    withView(PageImage, ImageBlock),
    withView(Callout, CalloutBlock),
    withView(Toggle, ToggleBlock),
    ToggleSummary,
    Columns,
    Column,
    withView(OfficeBlock, OfficeBlockView),
    withView(PageCardNode, PageCardBlock),
    withView(FileCardNode, FileBlock),
    withView(Contents, ContentsBlock),
    withView(OpenPoints, OpenPointsBlock),
    withView(Source, SourceBlock),
    withView(DocumentLink, DocumentLinkElement, 'span'),
    withView(Person, PersonElement, 'span'),
    withView(Citation, CitationElement, 'span'),
    withView(InlineMath, InlineMathElement, 'span'),
    withView(RawInline, RawInlineElement, 'span'),
    Placeholder.configure({
      includeChildren: true,
      placeholder: ({ editor, node }) => (['paragraph', 'heading', 'toggleSummary'].includes(node.type.name) ? placeholder(nameOf(node.type.name, editor.isEmpty)) : ''),
    }),
    PageUploads.configure(files ? { host: files } : {}),
    OpenSketches,
    PageClipboard.configure(onPicturesLeftOut ? { onPicturesLeftOut } : {}),
    ArrowWays,
    PlainTextFirst,
    TypedShortcuts,
    PageKeys,
    LineJoins,
    NeighbourLists,
    TabInText,
    PageHistory,
    CaretAfterRedo,
    KeptSelection,
    BlockKeys.configure({ openMenu: openBlockMenu }),
    ChangedBlocks,
    CitationNumbering,
    Passages,
    TitleRestInText.configure(titleRest),
    StarterInText.configure(starter),
    OfferedMenus,
    OpenToggles.configure(toggleMemory && { memory: toggleMemory }),
  ]
}
