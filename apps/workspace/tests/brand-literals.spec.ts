// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import postcss, { type Root, type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'
import { declaredExports, fileNames, nodesOf, parseSource, parseSourceOnce, productionSources, sourcesDeclaring, ts, walk } from '@/test-utils/source-ast'
import { srcEntries, srcPath } from '@/test-utils/source-tree'

const ROOT = process.cwd()
const TOKENS = 'ui/styles/tokens.css'

const PALETTE = 'ui/styles/data-palette.css'
const BRAND_TOKENS = 'shared/brand/tokens.vars.css'

const inTree = (path: string): boolean =>
  (path.startsWith('app/') || path.startsWith('ui/') || path.startsWith('shared/')) &&
  !path.startsWith('shared/brand/') &&
  !path.startsWith('shared/document-design/') &&
  !path.split('/').includes('dev')

const tsFiles = (): string[] => productionSources().filter(inTree)

const tsFilesNaming = (...words: string[]): string[] => tsFiles().filter((path) => fileNames(join(ROOT, path), words))

const cssFiles = (): string[] =>
  srcEntries()
    .filter((key) => key.split('.').pop() === 'css')
    .map((key) => relative(ROOT, srcPath(key, ROOT)).replace(/\\/g, '/'))
    .filter(inTree)

const CLASS_SEPARATORS = [' ', '\t', '\n', '\r']
const splitBy = (text: string, separators: readonly string[]): string[] =>
  separators
    .reduce<string[]>((parts, separator) => parts.flatMap((part) => part.split(separator)), [text])
    .filter((part) => part !== '')

const classesOfText = (text: string): string[] => splitBy(text, CLASS_SEPARATORS)

const utilityOf = (token: string): string => {
  const base = token.split(':').at(-1)?.split('/')[0] ?? ''
  return base.startsWith('!') ? base.slice(1) : base
}

const unvaried = (token: string): boolean => !token.includes(':')

const hasRun = (tokens: readonly string[], run: readonly string[]): boolean =>
  tokens.some((_, at) => run.every((name, offset) => tokens[at + offset] === name))

const tryParse = (path: string): ts.SourceFile | undefined => {
  try {
    return parseSource(path)
  } catch {
    return undefined
  }
}

const declarers = new Map<string, string[]>()

function moduleOf(name: string, within = ''): string {
  const declaring = declarers.get(name) ?? sourcesDeclaring(name)
  declarers.set(name, declaring)
  const paths = declaring.filter((path) => path.startsWith(within))
  expect(paths, `one module declares ${name}`).toHaveLength(1)
  return paths[0] ?? ''
}

const modulesOf = (...names: string[]): Set<string> => new Set(names.map((name) => moduleOf(name)))

type Summary = { literals: string[]; identifiers: string[] }
const summaries = new Map<string, Summary>()

function summaryOf(path: string): Summary {
  let summary = summaries.get(path)
  if (!summary) {
    const literals: string[] = []
    const identifiers = new Set<string>()
    const file = tryParse(path)
    if (file) {
      walk(file, (node) => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) literals.push(node.text)
        else if (ts.isIdentifier(node)) identifiers.add(node.text)
      })
    }
    summary = { literals, identifiers: [...identifiers] }
    summaries.set(path, summary)
  }
  return summary
}

const classRunsOf = (path: string): string[][] => summaryOf(path).literals.map(classesOfText)
const classesOf = (path: string): string[] => classRunsOf(path).flat()
const literalHasRun = (path: string, run: readonly string[]): boolean => classRunsOf(path).some((tokens) => hasRun(tokens, run))

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement

const tagOf = (element: Opening): string => (ts.isIdentifier(element.tagName) ? element.tagName.text : '')

function elementsNamed(root: ts.Node, tags: readonly string[]): Opening[] {
  return nodesOf(root, (node): node is Opening => (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && tags.includes(tagOf(node)))
}

function attributeOf(element: Opening, name: string): ts.JsxAttribute | undefined {
  return element.attributes.properties.find((property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && ts.isIdentifier(property.name) && property.name.text === name)
}

const stringAttribute = (element: Opening, name: string): string | undefined => {
  const initializer = attributeOf(element, name)?.initializer
  return initializer && ts.isStringLiteral(initializer) ? initializer.text : undefined
}

const sheets = new Map<string, Root>()
const sheet = (path: string): Root => {
  let root = sheets.get(path)
  if (!root) {
    root = postcss.parse(readFileSync(join(ROOT, path), 'utf8'))
    sheets.set(path, root)
  }
  return root
}

const valuesOf = (root: Root, prop: string): string[] => {
  const values: string[] = []
  root.walkDecls(prop, (declaration) => {
    values.push(declaration.value)
  })
  return values
}

const declarationsOf = (rule: Rule): Map<string, string> => {
  const values = new Map<string, string>()
  rule.each((node) => {
    if (node.type === 'decl') values.set(node.prop, node.value)
  })
  return values
}

function paperLayer(selector: ':root' | '.dark'): Map<string, string> {
  const rule = sheet(TOKENS).nodes.find(
    (node): node is Rule => node.type === 'rule' && node.selector === selector && node.nodes.some((child) => child.type === 'decl' && child.prop === '--sheet'),
  )
  return rule ? declarationsOf(rule) : new Map()
}

const light = (): Map<string, string> => paperLayer(':root')
const dark = (): Map<string, string> => paperLayer('.dark')

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const ratio = (a: string, b: string): number => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05)
}

const DATEIEN_MODULES = modulesOf(
  'ProjectSectionFrame',
  'ShelfHead',
  'SectionNav',
  'FileBrowserPane',
  'FileWorkspace',
  'FolderCard',
  'FolderCardFrame',
  'FileTileBody',
  'FileGrid',
  'FileListView',
  'FolderBrief',
  'FilesHeaderControls',
  'OpenMarksChip',
  'usePhoneRootTools',
  'ViewDetailsContent',
  'PageReadings',
  'FolderReadState',
  'FileName',
  'ViewHeader',
  'FileSearchField',
  'FolderBinPanel',
  'OpenPointsPanel',
  'AgentReading',
  'SemanticMatch',
  'MarkRowContent',
)
DATEIEN_MODULES.add(moduleOf('SelectionBar', 'ui/features/documents/'))
DATEIEN_MODULES.add(moduleOf('FileCard', 'ui/features/documents/'))
const DATEIEN_DIRECTORIES = ['ui/features/inbound-mail/']
const inDateien = (path: string): boolean => DATEIEN_MODULES.has(path) || DATEIEN_DIRECTORIES.some((dir) => path.startsWith(dir))

const AFFORDANCE_MODULES = new Set([
  ...DATEIEN_MODULES,
  ...modulesOf('FileFilterMenu', 'AssignPopover', 'UploadTray', 'FilingBar', 'FilingSuggestionSlot', 'HeldUploadDecision', 'SuggestionNotice', 'useDocumentActionMenu'),
])
const AFFORDANCE_DIRECTORIES = [...DATEIEN_DIRECTORIES, 'ui/features/documents/components/mail-thread/']
const inAffordance = (path: string): boolean => AFFORDANCE_MODULES.has(path) || AFFORDANCE_DIRECTORIES.some((dir) => path.startsWith(dir))

function pressKeyOf(element: Opening): string {
  const scope: ts.Node = elementOf(element) ?? element
  const testId = nodesOf(scope, ts.isJsxAttribute).find((attribute) => ts.isIdentifier(attribute.name) && attribute.name.text === 'data-testid')?.initializer
  if (testId && ts.isStringLiteral(testId)) return testId.text
  if (testId && ts.isJsxExpression(testId) && testId.expression && ts.isNoSubstitutionTemplateLiteral(testId.expression)) return testId.expression.text
  const translated = nodesOf(scope, ts.isCallExpression).find(
    (call) => ts.isIdentifier(call.expression) && /^t[A-Za-z]*$/.test(call.expression.text) && ts.isStringLiteral(call.arguments[0] as ts.Node),
  )
  return translated ? (translated.arguments[0] as ts.StringLiteral).text : 'unnamed'
}

const BOLD_ALLOWED = modulesOf('Logo', 'ReadingMilestoneCard')
const WHITE_ALLOWED = new Set([...modulesOf('ConnectorIcon', 'LiveCursor', 'CommentPin', 'PageThumbnailButton', 'SketchFigure', 'QuestionControl', 'PageMarks', 'MermaidDiagram', 'OlderPage', 'MinutesPaper', 'MinutesPage'), ...['PlanStage', 'SheetStage', 'PageExcerpt', 'SourceSheet'].map((name) => moduleOf(name, 'ui/features/mcp-apps/'))])
const CAPITALS_ALLOWED = new Set([...modulesOf('Logo', 'FileExtChip', 'FileListView', 'FolderBinPanel', 'DocumentKindThumbnail', 'MessageAuthor', 'AuthorityTag'), moduleOf('FileCard', 'ui/features/documents/')])
const H1_ALLOWED = new Set([
  ...modulesOf('WelcomeState', 'StatusScreen', 'OrganizationSetup', 'MarkdownH1', 'PageTitle'),
  moduleOf('RoundList', 'ui/features/project-intake/components/'),
  ...['RoundList', 'ReadingStep'].map((name) => moduleOf(name, 'ui/features/project-intake/sheet/')),
])
const LEGAL_DIRECTORY = 'app/legal/[slug]/'

describe('weight', () => {
  it('weights are 440, 500 and 600: nothing is bold or extrabold but the wordmark', () => {
    const bold = ['font-bold', 'font-extrabold', 'font-black']
    const offenders = tsFilesNaming(...bold)
      .filter((path) => !BOLD_ALLOWED.has(path))
      .filter((path) => classesOf(path).some((token) => bold.includes(utilityOf(token))))
    expect(offenders).toEqual([])
  })

  it('nothing is set lighter than the normal weight (Notion #38)', () => {
    const thin = ['font-thin', 'font-extralight', 'font-light']
    const classes = tsFilesNaming(...thin).filter((path) => classesOf(path).some((token) => thin.includes(utilityOf(token))))
    expect(classes).toEqual([])
    const weights = cssFiles().filter((path) => {
      const values: string[] = []
      sheet(path).walkDecls('font-weight', (declaration) => { values.push(declaration.value.split(' ')[0] ?? '') })
      return values.some((value) => ['normal', 'lighter', '100', '200', '300', '400'].includes(value))
    })
    expect(weights).toEqual([])
  })

  it('the stylesheet sets no weight above 600 outside the wordmark face', () => {
    const offenders = cssFiles().filter((path) => {
      const root = sheet(path)
      const heavy: string[] = []
      root.walkDecls('font-weight', (declaration) => { heavy.push(declaration.value.split(' ')[0] ?? '') })
      const faces: string[] = []
      root.walkAtRules('font-face', () => { faces.push('face') })
      return heavy.some((value) => ['700', '800', '900'].includes(value)) && faces.length === 0
    })
    expect(offenders).toEqual([])
  })
})

describe('page titles', () => {
  const isPageTitle = (element: Opening): boolean => {
    const classes = classesOfAttributes(element)
    return classes.some((token) => token.includes('text-page-title') || token.includes('sr-only')) || nodesOf(element.attributes, ts.isIdentifier).some((id) => id.text === 'PAGE_TITLE_CLASS')
  }
  const h1sOffending = (path: string): boolean => elementsNamed(parseSourceOnce(path), ['h1']).some((element) => !isPageTitle(element))

  it('every h1 is set as a page title: one size and one weight across the app', () => {
    const legal = (path: string): boolean => path.startsWith(LEGAL_DIRECTORY)
    const offenders = tsFilesNaming('h1').filter((path) => !H1_ALLOWED.has(path) && !legal(path)).filter(h1sOffending)
    expect(offenders).toEqual([])
  })

  it('the allowlist has no stale entry', () => {
    const stale = [...H1_ALLOWED].filter((path) => !h1sOffending(path))
    const legalOwnTitle = tsFiles().filter((path) => path.startsWith(LEGAL_DIRECTORY)).some(h1sOffending)
    expect(stale).toEqual([])
    expect(legalOwnTitle, 'a legal document keeps its own title').toBe(true)
  })
})

describe('white', () => {
  it('text-white and bg-white stay in the allowlist', () => {
    const offenders = tsFilesNaming('-white')
      .filter((path) => !WHITE_ALLOWED.has(path))
      .filter((path) => classesOf(path).some((token) => ['text', 'bg', 'border'].some((prefix) => utilityOf(token) === `${prefix}-white`)))
    expect(offenders).toEqual([])
  })

  it('no surface token is oklch(1 0 0)', () => {
    const declared: string[] = []
    sheet(TOKENS).walkDecls((declaration) => {
      if (declaration.value.includes('oklch(1 0 0)')) declared.push(declaration.prop)
    })
    expect(declared.filter((prop) => prop !== '--paper-ink-foreground')).toEqual([])
  })

  it('the browser-chrome colours are the app’s paper, which is its background', async () => {
    const { THEME_COLOR } = await import(join(ROOT, moduleOf('THEME_COLOR')))
    const light = paperLayer(':root')
    const dark = paperLayer('.dark')
    expect(THEME_COLOR).toEqual({ light: light.get('--paper'), dark: dark.get('--paper') })
    expect(light.get('--background')).toBe('var(--paper)')
  })
})

describe('data palette', () => {
  it('the chart series hexes are typed in ui/styles/data-palette.css and nowhere else', () => {
    const series: string[] = []
    sheet(PALETTE).walkDecls(/^--data-series-[1-8]$/, (declaration) => { series.push(declaration.value) })
    expect(series).toHaveLength(16)
    const offenders = [...tsFilesNaming(...series).filter((path) => summaryOf(path).literals.some((text) => series.some((hex) => text.includes(hex)))), ...cssFiles()
      .filter((path) => path !== PALETTE)
      .filter((path) => {
        const values: string[] = []
        sheet(path).walkDecls((declaration) => { values.push(declaration.value) })
        return values.some((value) => series.some((hex) => value.includes(hex)))
      })]
    expect(offenders).toEqual([])
  })
})

describe('capitals', () => {
  const setsCapitals = (path: string): boolean => classesOf(path).some((token) => token === 'uppercase') || summaryOf(path).identifiers.includes('uppercase')
  const setsCapitalsInStyle = (path: string): boolean => {
    let found = false
    sheet(path).walkDecls('text-transform', (declaration) => {
      if (declaration.value === 'uppercase') found = true
    })
    return found
  }

  it('only the wordmark and codes are set in capitals', () => {
    const offenders = [...tsFilesNaming('uppercase').filter((path) => setsCapitals(path) && !CAPITALS_ALLOWED.has(path)), ...cssFiles().filter(setsCapitalsInStyle)]
    expect(offenders).toEqual([])
  })

  it('the allowlist has no stale entry', () => {
    const stale = [...CAPITALS_ALLOWED].filter((path) => !setsCapitals(path))
    expect(stale).toEqual([])
  })
})

describe('answer text size', () => {
  const ANSWER_SIZES = ['1.0625rem', '17px', '15px', '13.5px'].map((size) => `text-[${size}]`)
  const answerModules = [...tsFiles()].filter(
    (path) =>
      path.startsWith('shared/components/MarkdownRenderer/') ||
      path.startsWith('ui/features/chat/components/agent-response/') ||
      path === moduleOf('AnatomyBlock') ||
      path.startsWith('ui/features/cards/'),
  )

  it('no answer surface sets the old in-between sizes (17px lede, 15px block body, 13.5px card row)', () => {
    const offenders = answerModules.filter((path) => classesOf(path).some((token) => ANSWER_SIZES.includes(utilityOf(token))))
    expect(offenders).toEqual([])
  })
})

describe('tracking', () => {
  it('nothing but the wordmark sets a negative letter-spacing', () => {
    const offenders = [
      ...tsFilesNaming('tracking-')
        .filter((path) => path !== moduleOf('Logo'))
        .filter((path) => classesOf(path).some((token) => ['tracking-tight', 'tracking-tighter'].includes(utilityOf(token)) || utilityOf(token).startsWith('tracking-[-'))),
      ...cssFiles().filter((path) => {
        let negative = false
        sheet(path).walkDecls('letter-spacing', (declaration) => {
          if (declaration.value.startsWith('-')) negative = true
        })
        return negative
      }),
    ]
    expect(offenders).toEqual([])
  })
})

describe('five neutrals, three elevations', () => {
  it('the light paper and desk are the brand’s surface and sunken surface (corporate design)', () => {
    const brand = sheet(BRAND_TOKENS)
    const ds = (name: string): string | undefined => valuesOf(brand, `--ds-${name}`)[0]
    const layer = light()
    expect(layer.get('--paper')).toBe(ds('surface'))
    expect(layer.get('--desk')).toBe(ds('surface-sunken'))
  })

  it('hairline and edge are ink alpha', () => {
    const layer = light()
    expect(layer.get('--hairline')).toBe('rgb(15 14 13 / 0.08)')
    expect(layer.get('--edge')).toBe('rgb(15 14 13 / 0.12)')
  })

  it('the neutral ladder steps at least 1.07:1 in both themes, and the dark desk is lighter than its paper', () => {
    for (const [selector, layer] of [[':root', light()], ['.dark', dark()]] as const) {
      const hex = (name: string): string => layer.get(`--${name}`) ?? ''
      for (const [a, b] of [['paper', 'desk'], ['desk', 'selected'], ['selected', 'pressed']]) {
        expect(ratio(hex(a ?? ''), hex(b ?? '')), `${selector} ${a} → ${b}`).toBeGreaterThanOrEqual(1.07)
      }
      if (selector === '.dark') expect(luminance(hex('desk'))).toBeGreaterThan(luminance(hex('paper')))
      if (selector === '.dark') expect(luminance(hex('sheet'))).toBeGreaterThan(luminance(hex('selected')))
      if (selector === ':root') expect(ratio(hex('sheet'), hex('selected')), `${selector} sheet → selected`).toBeGreaterThanOrEqual(1.2)
      expect(ratio(hex('paper'), hex('sheet')), `${selector} paper → sheet`).toBeGreaterThanOrEqual(1.04)
    }
  })

  it('the open mail row is the flat selected grey, held under the pointer, and its muted text holds 4.5:1 on it in both themes', () => {
    expect(literalHasRun(moduleOf('InboundMailRow'), ['data-current:bg-selected', 'data-current:hover:bg-selected'])).toBe(true)
    expect(classesOf(moduleOf('InboundMailRow')).some((token) => token.startsWith('data-current:shadow') || token.includes('data-current:bg-sheet'))).toBe(false)
    expect(ratio('#5e5b57', light().get('--selected') ?? '')).toBeGreaterThanOrEqual(4.5) // --ds-ink-muted, which the paper layer names through a var
    expect(ratio(dark().get('--muted-foreground') ?? '', dark().get('--selected') ?? '')).toBeGreaterThanOrEqual(4.5)
  })

  it('in light, quiet text and error text hold 4.5:1 on every grey a row rests on', () => {
    const light = (name: string): string => valuesOf(sheet(TOKENS), name)[0] ?? ''
    for (const ink of ['--text-color-subtle', '--text-color-feedback-danger'])
      for (const ground of ['--sheet', '--desk', '--selected'])
        expect(ratio(light(ink), light(ground)), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5)
  })

  it('in dark text, muted text and the ring hold their contrast on the lightest step a row reaches, the pressed grey', () => {
    const layer = dark()
    const pressed = layer.get('--pressed') ?? ''
    expect(ratio(layer.get('--ink') ?? '', pressed)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(layer.get('--muted-foreground') ?? '', pressed)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(layer.get('--ring') ?? '', pressed)).toBeGreaterThanOrEqual(3)
  })
})

const classesOfAttributes = (element: Opening): string[] =>
  nodesOf(element.attributes, ts.isStringLiteralLike).flatMap((literal) => classesOfText(literal.text))

const elementOf = (opening: Opening): ts.JsxElement | undefined => {
  const parent = opening.parent
  return ts.isJsxOpeningElement(opening) && parent && ts.isJsxElement(parent) ? parent : undefined
}

const DATEIEN_DIRS = ['ui/features/documents/', 'ui/features/inbound-mail/']
const inDocumentsOrMail = (path: string): boolean => DATEIEN_DIRS.some((dir) => path.startsWith(dir))

describe('the secondary press', () => {
  it('Dateien and the E-Mail-Eingang set no outline button', () => {
    const offenders = tsFiles()
      .filter(inDocumentsOrMail)
      .filter((path) =>
        elementsNamed(parseSourceOnce(path), ['Button', 'BusyButton']).some((element) => {
          const variant = attributeOf(element, 'variant')?.initializer
          if (variant && ts.isStringLiteral(variant)) return variant.text === 'outline'
          return variant !== undefined && nodesOf(variant, ts.isStringLiteralLike).some((literal) => literal.text === 'outline')
        }),
      )
    expect(offenders).toEqual([])
  })
})

describe('press, thumb and sheet', () => {
  it('the thumb has an edge at 3:1 against its track in dark, where its fill stands only 1.2:1 above it', () => {
    const layer = dark()
    expect(layer.get('--elevation-thumb')?.startsWith('0 0 0 1px var(--field-border)')).toBe(true)
    expect(ratio(layer.get('--field-border') ?? '', layer.get('--desk') ?? '')).toBeGreaterThanOrEqual(3)
  })

  it('Dateien draws neither look itself: no shadow-xs or shadow-press outside the kit, no fill over a press', () => {
    const surface = tsFiles().filter((path) => inAffordance(path) && !path.startsWith('ui/components/'))
    const looks = surface.filter((path) => classesOf(path).some((token) => unvaried(token) && ['shadow-xs', 'shadow-press'].includes(token)))
    expect(looks).toEqual([])
    const filled = surface.filter((path) =>
      elementsNamed(parseSourceOnce(path), ['Button', 'BusyButton']).some(
        (element) =>
          stringAttribute(element, 'variant') === 'secondary' &&
          (stringAttribute(element, 'className') ?? '')
            .split(' ')
            .some((token) => unvaried(token) && token.startsWith('bg-') && token !== 'bg-sheet' && !token.startsWith('bg-sheet-') && /^[a-z]$/.test(token.charAt(3))),
      ),
    )
    expect(filled).toEqual([])
  })
})

describe('lines for lists, space for sections', () => {
  const classesWithoutHeader = (path: string): string[] => {
    const tokens: string[] = []
    walk(parseSourceOnce(path), (node) => {
      if (!(ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))) return
      const declaration = node.parent && ts.isVariableDeclaration(node.parent) ? node.parent : undefined
      if (declaration && ts.isIdentifier(declaration.name) && declaration.name.text === 'SECTION_HEADER_CLASS') return
      tokens.push(...classesOfText(node.text))
    })
    return tokens
  }

  it('Dateien and the E-Mail-Eingang draw no rule between sections (a list’s rows use ROW_HAIRLINE)', () => {
    const offenders = tsFiles()
      .filter(inDateien)
      .filter((path) => classesWithoutHeader(path).some((token) => unvaried(token) && ['border-t', 'border-b', 'divide-y', 'border-dashed'].includes(utilityOf(token))))
    expect(offenders).toEqual([])
  })

  it('one inset rule: every row line in Dateien is ROW_HAIRLINE or its table form, never a hairline of its own', () => {
    const ownLines = tsFiles()
      .filter(inDateien)
      .filter((path) => classesOf(path).includes('after:bg-hairline') || summaryOf(path).literals.some((text) => text.includes('linear-gradient(var(--hairline)')))
    expect(ownLines).toEqual([])
    for (const name of ['InboundMailRow', 'AttachmentRow', 'FolderRow', 'FileListView']) {
      expect(summaryOf(moduleOf(name)).identifiers.some((identifier) => identifier.includes('ROW_HAIRLINE')), name).toBe(true)
    }
  })

  it('Dateien names its planes: no „one grey“ fill (bg-muted, bg-secondary) where a desk, a sheet or a selection is meant', () => {
    const surfaces = new Set([...modulesOf('DocumentKindThumbnail', 'ViewPlan', 'FileTextPage', 'InspectorGroup')])
    const offenders = tsFiles()
      .filter((path) => inDateien(path) || surfaces.has(path))
      .filter((path) => classesOf(path).some((token) => unvaried(token) && ['bg-muted', 'bg-secondary'].includes(utilityOf(token))))
    expect(offenders).toEqual([])
  })
})

const WORD_GHOSTS_ALLOWED: Record<string, string> = {
  'InboundMailWorkspace#inbound-mail-back': 'navigation: the way back to the list',
  'FileFilterMenu#file-filter-direction': 'a menu row: it flips the order the row above chose',
  'MailText#text.showLess': 'disclosure: it shows the rest of the mail already there',
  'MailText#text.hideQuoted': 'disclosure: it shows the quoted mail already there',
  'SelectionBar#selection-all': 'it refines the pick beside the bar’s one action, the move',
  'UploadTray#uploads.actions.cancelAll': 'the tray’s way out, on the headline’s row: as a press it took a row of its own on a phone',
}

describe('a press looks pressable', () => {
  const wordGhosts = (): { path: string; keys: string[] }[] =>
    tsFiles()
      .filter(inAffordance)
      .flatMap((path) => {
        const file = parseSourceOnce(path)
        const names = declaredExports(file)
        return elementsNamed(file, ['Button', 'BusyButton', 'SuggestionButton'])
          .filter((element) => {
            const variant = attributeOf(element, 'variant')?.initializer
            const ghost = variant !== undefined && (ts.isStringLiteral(variant) ? ['ghost', 'link'].includes(variant.text) : nodesOf(variant, ts.isStringLiteralLike).some((literal) => ['ghost', 'link'].includes(literal.text)))
            const size = attributeOf(element, 'size')?.initializer
            const icon = size !== undefined && (ts.isStringLiteral(size) ? size.text.startsWith('icon') : nodesOf(size, ts.isStringLiteralLike).some((literal) => literal.text.startsWith('icon')))
            return ghost && !icon
          })
          .map((element) => names.map((name) => `${name}#${pressKeyOf(element)}`))
          .map((keys) => ({ path, keys }))
      })

  it('a worded press on Dateien, the preview and the brief is tonal unless the allowlist says why not', () => {
    const offenders = wordGhosts().filter(({ keys }) => !keys.some((key) => key in WORD_GHOSTS_ALLOWED))
    expect(offenders.map(({ keys }) => keys[0] ?? '')).toEqual([])
  })

  it('the allowlist has no stale entry', () => {
    const keys = new Set(wordGhosts().flatMap(({ keys: candidates }) => candidates))
    expect(Object.keys(WORD_GHOSTS_ALLOWED).filter((key) => !keys.has(key))).toEqual([])
  })
})

describe('a choice sits on its track', () => {
  it('every single choice on Dateien, the preview and the brief is segmented', () => {
    const offenders = tsFiles()
      .filter(inAffordance)
      .filter((path) =>
        elementsNamed(parseSourceOnce(path), ['ToggleGroup']).some(
          (element) => stringAttribute(element, 'type') === 'single' && attributeOf(element, 'segmented') === undefined && !classesOfAttributes(element).includes('segmented'),
        ),
      )
    expect(offenders).toEqual([])
  })
})

describe('a small button has one text size', () => {
  const TEXT_SIZE = /^text-(xs|sm|base|lg|xl|name|meta|section|\[[0-9.]+(px|rem)\])$/
  const COMPACT_HEIGHT = /^h-(5|6|7|\[\d+px\])$/
  const resizes = (element: Opening): boolean => {
    const utilities = classesOfAttributes(element).filter(unvaried)
    const bordered = [undefined, 'default', 'secondary', 'destructive'].includes(stringAttribute(element, 'variant')) && (attributeOf(element, 'variant') === undefined || stringAttribute(element, 'variant') !== undefined)
    return stringAttribute(element, 'size') === 'sm' && bordered && utilities.some((utility) => TEXT_SIZE.test(utility)) && !utilities.some((utility) => COMPACT_HEIGHT.test(utility))
  }

  it('a filled or bordered 32px button takes the kit’s size; only one made lower sets its own', () => {
    const offenders = tsFilesNaming('Button').filter((path) => elementsNamed(parseSourceOnce(path), ['Button']).some(resizes))
    expect(offenders).toEqual([])
  })

  it('no row sets the text size of the buttons in it', () => {
    const offenders = tsFilesNaming('[data-slot=button]').filter((path) => classesOf(path).some((token) => /\[data-slot=button\]\]:text-(xs|sm|base|name|\[\d)/.test(token)))
    expect(offenders).toEqual([])
  })
})

describe('one ramp, one scale', () => {
  const surface = (): string[] => tsFiles().filter(inDateien)
  const offending = (test: (utility: string) => boolean): string[] => surface().filter((path) => classesOf(path).some((token) => test(utilityOf(token))))

  it('text is the ramp: 11px codes and counts, 12px meta, 13px names, 14px body, 16px fields, 18px a mail subject', () => {
    expect(offending((utility) => /^text-\[[0-9.]+(px|rem)\]$/.test(utility) && utility !== 'text-[13px]' && utility !== 'text-[11px]')).toEqual([])
    expect(offending((utility) => ['text-xl', 'text-2xl', 'text-3xl'].includes(utility))).toEqual([])
  })

  it('line heights are the named steps, never a typed ratio', () => {
    expect(offending((utility) => utility.startsWith('leading-['))).toEqual([])
  })

  it('a radius is a step of the app ladder by its name (inline, control, surface, overlay, full)', () => {
    const radii = ['rounded', 'rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-xl']
    expect(surface().filter((path) => classesOf(path).some((token) => unvaried(token) && radii.includes(token.startsWith('!') ? token.slice(1) : token)))).toEqual([])
  })

  it('a press is the kit’s 32px (`size="sm"`), never a 28px override', () => {
    expect(offending((utility) => utility === 'h-7')).toEqual([])
  })

  it('an empty state is bare, never the kit’s dashed grey panel', () => {
    const offenders = surface().filter((path) => elementsNamed(parseSourceOnce(path), ['EmptyState']).some((element) => stringAttribute(element, 'variant') !== 'bare'))
    expect(offenders).toEqual([])
  })

  it('a listing is the shared container, never a typed 1280px', () => {
    expect(offending((utility) => utility === 'max-w-[1280px]')).toEqual([])
  })
})

describe('the agent’s disc', () => {
  const CLAIMS_A_SUGGESTION = modulesOf('AttachmentRow', 'FolderChoice')
  it('Dateien and the E-Mail-Eingang draw it only where it marks a suggestion', () => {
    const offenders = tsFiles()
      .filter(inDateien)
      .filter((path) => summaryOf(path).identifiers.includes('AgentGlyph') && !CLAIMS_A_SUGGESTION.has(path))
    expect(offenders).toEqual([])
  })
})

describe('one separator', () => {
  const UNBOUND = ' · '
  const unboundSeparator = (path: string): boolean => {
    let found = false
    walk(parseSourceOnce(path), (node) => {
      if (ts.isStringLiteral(node) && node.text === UNBOUND) found = true
      if ((ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) && node.text.startsWith(UNBOUND)) found = true
      if (ts.isJsxText(node) && node.text.startsWith(UNBOUND)) found = true
    })
    return found
  }

  it('Dateien and the E-Mail-Eingang join clauses with the bound separator, never a bare „ · “', () => {
    expect(tsFiles().filter(inDateien).filter(unboundSeparator)).toEqual([])
  })

  it('the E-Mail-Eingang’s copy binds every middot to the clause before it', () => {
    const offenders = (['de', 'en'] as const).flatMap((locale) => {
      const copy: string[] = []
      const visit = (value: unknown): void => {
        if (typeof value === 'string') copy.push(value)
        else if (value && typeof value === 'object') Object.values(value).forEach(visit)
      }
      visit(inboundMailCopy.messages[locale])
      return copy.filter((text) => text.includes(UNBOUND)).map((text) => `${locale}: ${text.trim()}`)
    })
    expect(offenders).toEqual([])
  })
})

describe('one size for a segmented control', () => {
  it('every worded segmented group in Dateien is 14px', () => {
    const offenders = tsFiles()
      .filter(inDateien)
      .filter((path) =>
        elementsNamed(parseSourceOnce(path), ['ToggleGroup']).some((element) => {
          const segmented = attributeOf(element, 'segmented') !== undefined || classesOfAttributes(element).includes('segmented')
          const icon = (stringAttribute(element, 'size') ?? '').startsWith('icon')
          return segmented && !icon && !classesOfAttributes(element).includes('[&>button]:text-sm')
        }),
      )
    expect(offenders).toEqual([])
  })
})
