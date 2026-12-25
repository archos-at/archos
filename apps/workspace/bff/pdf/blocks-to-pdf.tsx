import React from 'react'
import { Document, Font, Page, StyleSheet, View } from '@react-pdf/renderer'

import { Link, Text } from './printable-text'
import type { DocBlock, DocRun } from '@/lib/answer-export/blocks'
import { PRODUCT_NAME } from '@/lib/brand'
import { CoverContent, COVER_PAGE_STYLE, PageFooter, RunningHeader, type CoverInfo } from './branding'
import { PDF_PAGE, PDF_THEME, PDF_TYPE } from './theme'

const FONT_FAMILY = 'Helvetica'

Font.registerHyphenationCallback((word) => [word])

const styles = StyleSheet.create({
  page: {
    fontFamily: FONT_FAMILY,
    fontSize: PDF_TYPE.body,
    color: PDF_THEME.body,
    backgroundColor: PDF_THEME.paper,
    paddingTop: PDF_PAGE.marginTop,
    paddingBottom: PDF_PAGE.marginBottom,
    paddingHorizontal: PDF_PAGE.margin,
  },

  h2Group: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 10,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: PDF_THEME.rule,
  },
  h2Mark: {
    width: 5,
    height: 5,
    marginRight: 8,
    backgroundColor: PDF_THEME.accent,
  },
  h2: {
    fontSize: PDF_TYPE.h2,
    fontWeight: 'bold',
    color: PDF_THEME.ink,
    lineHeight: PDF_TYPE.lineHeightTight,
    letterSpacing: -0.2,
  },
  h3: {
    fontSize: PDF_TYPE.h3,
    fontWeight: 'bold',
    color: PDF_THEME.ink,
    letterSpacing: 0.3,
    marginTop: 14,
    marginBottom: 5,
  },

  body: { marginBottom: 8, lineHeight: PDF_TYPE.lineHeight },
  meta: {
    fontSize: PDF_TYPE.meta,
    color: PDF_THEME.subtle,
    marginBottom: 5,
    lineHeight: 1.4,
  },

  bulletRow: { flexDirection: 'row', marginBottom: 4 },
  bulletMark: {
    width: 12,
    color: PDF_THEME.accent,
    fontWeight: 'bold',
  },
  bulletBody: { flexGrow: 1, flexBasis: 1, lineHeight: PDF_TYPE.lineHeight },

  rule: {
    borderBottomWidth: 1,
    borderBottomColor: PDF_THEME.rule,
    marginTop: 14,
    marginBottom: 16,
  },

  bold: { fontWeight: 'bold', color: PDF_THEME.ink },
  link: { color: PDF_THEME.accentInk, textDecoration: 'underline' },
})

const LINKISH = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>()[\]]+)/g

const trimUrl = (url: string): string => url.replace(/[.,;:!?'"]+$/, '')

const inlineNodes = (text: string, keyPrefix: string): React.ReactNode[] => {
  const nodes: React.ReactNode[] = []
  let cursor = 0
  let key = 0

  LINKISH.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = LINKISH.exec(text)) !== null) {
    const [full, mdLabel, mdUrl, bare] = match
    const url = bare ? trimUrl(bare) : mdUrl
    const label = bare ? url : mdLabel
    const end = bare ? match.index + url.length : match.index + full.length

    if (match.index > cursor) {
      nodes.push(<Text key={`${keyPrefix}-t${key++}`}>{text.slice(cursor, match.index)}</Text>)
    }
    nodes.push(
      <Link key={`${keyPrefix}-a${key++}`} src={url} style={styles.link}>
        {label}
      </Link>
    )
    cursor = end
    LINKISH.lastIndex = end
  }

  if (cursor < text.length) {
    nodes.push(<Text key={`${keyPrefix}-t${key++}`}>{text.slice(cursor)}</Text>)
  }
  return nodes
}

const runNodes = (runs: DocRun[], keyPrefix: string): React.ReactNode[] =>
  runs.map((run, index) => (
    <Text key={`${keyPrefix}-r${index}`} style={run.bold ? styles.bold : undefined}>
      {inlineNodes(run.text, `${keyPrefix}-r${index}`)}
    </Text>
  ))

export type PdfBlock = Exclude<DocBlock, { kind: 'table' }>

const headingNode = (
  block: Extract<PdfBlock, { kind: 'heading' }>,
  key: string
): React.ReactNode => {
  if (block.level === 2) {
    return (
      <View key={key} style={styles.h2Group} wrap={false} minPresenceAhead={64}>
        <View style={styles.h2Mark} />
        <Text style={styles.h2}>{block.text}</Text>
      </View>
    )
  }
  return (
    <Text key={key} style={styles.h3} minPresenceAhead={56}>
      {block.text}
    </Text>
  )
}

const paragraphNode = (block: Extract<PdfBlock, { kind: 'paragraph' }>, key: string): React.ReactNode => (
  <Text key={key} style={block.style === 'meta' ? styles.meta : styles.body}>
    {runNodes(block.runs, key)}
  </Text>
)

const bulletsNode = (
  block: Extract<PdfBlock, { kind: 'bullets' }>,
  key: string
): React.ReactNode => (
  <View key={key} style={{ marginBottom: 8 }}>
    {block.items.map((item, index) => (
      <View key={`${key}-i${index}`} style={[styles.bulletRow, { paddingLeft: 12 * (block.levels?.[index] ?? 0) }]}>
        <Text style={styles.bulletMark}>•</Text>
        <Text style={styles.bulletBody}>{runNodes(item, `${key}-i${index}`)}</Text>
      </View>
    ))}
  </View>
)

const blockNode = (block: PdfBlock, index: number): React.ReactNode => {
  const key = `b${index}`
  switch (block.kind) {
    case 'heading':
      return headingNode(block, key)
    case 'paragraph':
      return paragraphNode(block, key)
    case 'bullets':
      return bulletsNode(block, key)
    case 'rule':
      return <View key={key} style={styles.rule} />
  }
}

export const blockNodes = (blocks: PdfBlock[]): React.ReactNode[] => blocks.map(blockNode)

export interface BlocksDocumentProps {
  cover: CoverInfo
  blocks: PdfBlock[]
  keywords?: string
}

export const BlocksDocument: React.FC<BlocksDocumentProps> = ({
  cover,
  blocks,
  keywords,
}) => (
  <Document
    title={cover.title}
    author={PRODUCT_NAME}
    creator={PRODUCT_NAME}
    producer={PRODUCT_NAME}
    keywords={keywords}
  >
    <Page size="A4" style={COVER_PAGE_STYLE}>
      <CoverContent cover={cover} />
    </Page>
    <Page size="A4" style={styles.page}>
      <RunningHeader title={cover.title} />
      <PageFooter />
      {blockNodes(blocks)}
    </Page>
  </Document>
)
