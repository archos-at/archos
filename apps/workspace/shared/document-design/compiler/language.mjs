/** What an office decides about its design beyond values. Every option is one a good office could choose; the first is the house's own.
 * @type {Record<string, readonly string[]>} */
export const LANGUAGE = {
  titles: ['quiet', 'strong'],
  accent: ['findings', 'figures', 'titles'],
  tables: ['lines', 'bands', 'grid'],
  corners: ['square', 'round'],
}
export const LANGUAGE_AXES = Object.keys(LANGUAGE)
export const HOUSE_LANGUAGE = Object.fromEntries(LANGUAGE_AXES.map((axis) => [axis, LANGUAGE[axis][0]]))

/** Millimetres. */
export const ROUND_CORNER = 1.5

export const languageOf = (design) => ({ ...HOUSE_LANGUAGE, ...design.language })

const RULES = {
  titles: {
    quiet: 'Titles stand out by size and by the space around them. They keep `type.heading.weight`.',
    strong: 'Titles are set in the heaviest file of `type.heading`, on pages, slides and sheets alike.',
  },
  accent: {
    findings: '`accent` marks a finding, a defect or a missed deadline, beside a word that says what it is. Titles and figures stay in `ink`.',
    figures: '`accent` colours the key figures, on pages, slides and sheets. It also marks a finding, beside a word that says what it is. Titles stay in `ink`.',
    titles: '`accent` colours the titles and headings: it is the office\u2019s own colour. It also marks a finding, beside a word that says what it is. Figures stay in `ink`.',
  },
  tables: {
    lines: 'Tables have a `lineStrong` rule under the head and `line` hairlines between rows, and no vertical lines.',
    bands: 'Tables have a `lineStrong` rule under the head and `band` behind every second row, and no other lines.',
    grid: 'Tables have `line` hairlines around every cell and a `lineStrong` rule under the head.',
  },
  corners: {
    square: 'Cards, panels, diagram nodes and bars have square corners.',
    round: 'Cards, panels and diagram nodes have slightly rounded corners (`roundRect` on a slide). Pages and tables stay square.',
  },
}

const FLOOR = [
  'Text stays readable: 4.5:1 on its ground, and never under the smallest size in `type`.',
  'Nothing overlaps, is cut off or runs past the edge.',
  'Bars start at zero, numbers carry their unit, and what a figure rests on is named.',
  'Nothing is made up: no picture, logo or number that nobody supplied.',
]

const list = (lines) => lines.map((line) => `- ${line}`).join('\n')

/** The rules a file is made by: the office's choices and its own words, over what always holds. A look without choices keeps its README as it is. */
export function rulesFor(design, words) {
  if (!design.language) return words
  const language = languageOf(design)
  const own = words.trim()
  return `# How ${design.name} designs

This is the office's own design language, and it comes before the style advice of any
skill. Where it says nothing, compose as the skills advise. The slots it names are in
\`design.json\`. A template or a look the person hands over in the conversation wins.
Where a slot's \`usage\` line says otherwise, this page holds.

## Its choices

${list(LANGUAGE_AXES.map((axis) => RULES[axis][language[axis]]))}
${own ? `\n## In its own words\n\nWhere these differ from the choices above, these hold.\n\n${own.replace(/^#{1,2} /gm, '### ')}\n` : ''}
## What holds in every office

If a wish above would break one of these, do the nearest thing that keeps it.

${list(FLOOR)}
`
}

export function languageProblems(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ['language is not an object']
  const problems = Object.keys(value).filter((axis) => !LANGUAGE_AXES.includes(axis)).map((axis) => `language.${axis} is not a slot`)
  for (const axis of LANGUAGE_AXES) {
    if (!LANGUAGE[axis].includes(value[axis])) problems.push(`language.${axis} ${JSON.stringify(value[axis])} is not one of ${LANGUAGE[axis].join(', ')}`)
  }
  return problems
}

/** The slot titles and key figures take their colour from. */
export const toneOf = (language, place) => (language.accent === place ? 'accent' : 'ink')
