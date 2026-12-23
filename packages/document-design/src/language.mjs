/** The first option of each axis is the house's own. @type {Record<string, readonly string[]>} */
export const LANGUAGE = {
  titles: ['quiet', 'strong'],
  align: ['left', 'center'],
  accent: ['findings', 'figures', 'titles'],
  tables: ['lines', 'bands', 'grid', 'head'],
  logo: ['top-right', 'top-left', 'bottom-left', 'bottom-right'],
  figures: ['band', 'plain'],
  corners: ['square', 'round'],
}
export const LANGUAGE_AXES = Object.keys(LANGUAGE)
export const HOUSE_LANGUAGE = Object.fromEntries(LANGUAGE_AXES.map((axis) => [axis, LANGUAGE[axis][0]]))

export const ROUND_CORNER_MM = 1.5

export const languageOf = (design) => ({ ...HOUSE_LANGUAGE, ...design.language })

export const toneOf = (language, place) => (language.accent === place ? 'accent' : 'ink')

/** One colour, one job: a finding is in the accent only where neither titles nor key figures have it. */
export const findingTone = (language) => toneOf(language, 'findings')

export function logoPlace(language) {
  const [edge, side] = language.logo.split('-')
  return { edge, side, number: side === 'right' ? 'left' : 'right' }
}

const INK_FINDING = 'A finding is set in `ink`, bold, beside a word that says what it is, and never in `accent`.'

const RULES = {
  titles: {
    quiet: 'Titles stand out by size and by the space around them. They keep `type.heading.weight`.',
    strong: 'Titles are set in the heaviest file of `type.heading`, on pages, slides and sheets alike.',
  },
  align: {
    left: 'Titles stand at the left edge, in line with the text.',
    center: 'The title of a document, a slide and a sheet is centred. Headings inside the text and the text itself stay left.',
  },
  accent: {
    findings: '`accent` marks a finding, a defect or a missed deadline, beside a word that says what it is. Titles and figures stay in `ink`.',
    figures: `\`accent\` colours the key figures, on pages, slides and sheets. Titles stay in \`ink\`. ${INK_FINDING}`,
    titles: `\`accent\` colours the titles and headings: it is the office’s own colour. Figures stay in \`ink\`. ${INK_FINDING}`,
  },
  tables: {
    lines: 'Tables have a `lineStrong` rule under the head and `line` hairlines between rows, and no vertical lines.',
    bands: 'Tables have a `lineStrong` rule under the head and `band` behind every second row, and no other lines.',
    grid: 'Tables have `line` hairlines around every cell, closed on all four sides, and a `lineStrong` rule under the head.',
    head: 'The head row of a table is filled with `accent`, its text in the colour that reads best on it. `line` hairlines stand between the rows below. An accent that hardly shows on paper gets a `lineStrong` rule under the head as well.',
  },
  logo: {
    'top-right': 'at the top right',
    'top-left': 'at the top left',
    'bottom-left': 'at the bottom left',
    'bottom-right': 'at the bottom right',
  },
  figures: {
    band: 'Key figures stand in a row on a `band` ground.',
    plain: 'Key figures stand free on the page: large, with no ground and no box.',
  },
  corners: {
    square: 'Cards, panels, diagram nodes and bars have square corners.',
    round: 'Cards, panels and diagram nodes have slightly rounded corners (`roundRect` on a slide). Pages, tables, and a row of figures in Word and Excel stay square.',
  },
}

const ORDER = [
  'what the person says in this conversation, for this file',
  'a template they give',
  'the office’s own words below',
  'its choices below',
  'the format skill',
]

const STAYS = [
  'A colour the reader already reads as meaning keeps it: existing, demolished and new work, energy classes, a zoning plan’s uses, on track, at risk and late. Name each in a legend or a label. `series` only tells series apart.',
  'A light colour gets a `lineStrong` edge.',
  'At most three series are told apart by colour, a fourth goes to “Other” or a second chart, and a pie has three parts at most.',
  'No bold, italic or capitals inside running text. Numbers stand right-aligned in a table.',
  '`type.mono` is only for codes and identifiers: a plan number, a file name, a formula.',
]

const FLOOR = [
  'Text stays readable: 4.5:1 on its ground, and never under the smallest size in `type`.',
  'No text is cut off, covered or run into by something else. A picture may fill the page to its edge and be cropped, and text may stand on it where it reads at 4.5:1.',
  'Bars start at zero, numbers carry their unit, and what a figure rests on is named.',
  'Nothing is made up: no picture, logo or number that nobody supplied.',
  'Nothing of ours is printed on the page: no logo, no name and no “made by an agent”. That goes into the file’s metadata.',
]

const list = (lines) => lines.map((line) => `- ${line}`).join('\n')

function logoRule(design, language) {
  if (!design.assets?.logo) return []
  const { edge, number } = logoPlace(language)
  const page = edge === 'top' ? `the page number stands at the bottom ${number}` : `the page number moves to the bottom ${number}`
  return [`The office’s logo is \`${design.assets.logo}\` (\`build/logo.png\` for Word and slides). It stands ${RULES.logo[language.logo]} on every page and every slide; ${page}.`]
}

function choiceRules(design) {
  const language = languageOf(design)
  return LANGUAGE_AXES.flatMap((axis) => (axis === 'logo' ? logoRule(design, language) : [RULES[axis][language[axis]]]))
}

function templateRule(design) {
  return design.templates?.docx ? '\nWord files take their titles, header and footer from the office’s template (`' + design.templates.docx + '`); the choices fill only what it leaves open.\n' : ''
}

function withFenceClosed(words) {
  let open = null
  for (const line of words.split('\n')) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!fence) continue
    if (open === null) open = fence[1]
    else if (fence[1][0] === open[0] && fence[1].length >= open.length && fence[2].trim() === '') open = null
  }
  return open === null ? words : `${words}\n${open}`
}

export const plainName = (name) => String(name).replace(/\s+/g, ' ').trim().slice(0, 120)

export function rulesFor(design, words) {
  if (!design.language) return words
  const own = withFenceClosed(words.trim())
  return `# How ${plainName(design.name)} designs

Who decides the look, first to last:

${ORDER.map((who, index) => `${index + 1}. ${who}`).join('\n')}

A lower line only fills what the higher ones leave open. The floors at the end hold
against all of them: do the nearest thing that keeps the floor, and say so in one
sentence. The slots named here are in \`design.json\`.
${own ? `\n## In its own words\n\n${own.replace(/^#{1,2} /gm, '### ')}\n` : ''}
## Its choices

${list(choiceRules(design))}
${templateRule(design)}
## What stays unless the office says otherwise

${list(STAYS)}

## What holds in every office

${list(FLOOR)}
`
}

const BAND_USES = (language) => [
  ...(language.figures === 'band' ? ['a figure row'] : []),
  language.tables === 'bands' ? 'every second table row' : language.tables === 'head' ? 'a finding' : 'a table head',
]

const USAGE = {
  ink: ({ accent }) => ({ findings: 'Titles and key figures.', figures: 'Titles, and a finding in bold.', titles: 'Key figures, and a finding in bold.' })[accent],
  accent: ({ accent, tables }) => {
    const use = { findings: 'A finding, a defect or a deviation', figures: 'Key figures', titles: 'Titles and headings' }[accent]
    return `${use}${tables === 'head' ? ', and the head row of a table' : ', and nothing else'}.`
  },
  lineStrong: ({ tables }) => (tables === 'head' ? 'The edge of a card or a light colour, and the rule under a table head whose fill hardly shows.' : 'The one rule under a table head.'),
  band: (language) => `A quiet ground behind ${BAND_USES(language).join(' or ')}.`,
}

const everyLanguage = LANGUAGE_AXES.reduce((all, axis) => all.flatMap((language) => LANGUAGE[axis].map((option) => ({ ...language, [axis]: option }))), [{}])
const WRITTEN = Object.fromEntries(Object.entries(USAGE).map(([slot, usage]) => [slot, new Set(everyLanguage.map(usage))]))

export function withUsage(design) {
  if (!design.language) return design
  const language = languageOf(design)
  const color = { ...design.color }
  for (const [slot, usage] of Object.entries(USAGE)) {
    if (color[slot] && WRITTEN[slot].has(color[slot].usage)) color[slot] = { ...color[slot], usage: usage(language) }
  }
  return { ...design, color }
}

export function languageProblems(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ['language is not an object']
  return Object.entries(value).flatMap(([axis, option]) => {
    if (!LANGUAGE_AXES.includes(axis)) return [`language.${axis} is not a slot`]
    return LANGUAGE[axis].includes(option) ? [] : [`language.${axis} ${JSON.stringify(option)} is not one of ${LANGUAGE[axis].join(', ')}`]
  })
}
