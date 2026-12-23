import type { Extensions } from '@tiptap/core'
import { Placeholder } from '@tiptap/extensions'
import { TableRow } from '@tiptap/extension-table'
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { ComponentType } from 'react'
import { CalloutBlock } from '../blocks/callout-block'
import { FileBlock, PageCardBlock } from '../blocks/card-blocks'
import { ContentsBlock } from '../blocks/contents-block'
import { ImageBlock } from '../blocks/image-block'
import { DocumentLinkElement, InlineMathElement, PersonElement, RawInlineElement } from '../blocks/inline-elements'
import { OfficeBlock as OfficeBlockView } from '../blocks/office-block'
import { OpenPointsBlock } from '../blocks/open-points-block'
import { SourceBlock } from '../blocks/source-block'
import { ToggleBlock } from '../blocks/toggle-block'
import { BlockKeys } from './block-keys'
import { ChangedBlocks } from './changed-blocks'
import { PageKeys } from './page-keys'
import { Passages } from './page-passages'
import { PageTaskBox } from './task-boxes'
import { TitleRestInText, type TitleRestMoves } from './title-rest'
import {
  Callout,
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
  titleRest,
}: {
  placeholder: (kind: PlaceholderKind) => string
  taskLabel: (text: string) => string
  openBlockMenu: () => boolean
  titleRest?: TitleRestMoves
}): Extensions {
  return [
    pageStarterKit,
    PageQuote,
    PageCode,
    PageCodeBlock,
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
    withView(InlineMath, InlineMathElement, 'span'),
    withView(RawInline, RawInlineElement, 'span'),
    Placeholder.configure({
      includeChildren: true,
      placeholder: ({ editor, node }) => (['paragraph', 'heading', 'toggleSummary'].includes(node.type.name) ? placeholder(nameOf(node.type.name, editor.isEmpty)) : ''),
    }),
    PageKeys,
    BlockKeys.configure({ openMenu: openBlockMenu }),
    ChangedBlocks,
    Passages,
    TitleRestInText.configure(titleRest),
  ]
}
