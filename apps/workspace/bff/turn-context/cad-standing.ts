import { PRODUCT_NAME } from '@/lib/brand'
import type { CadStanding } from '@/lib/cad/turn-standing'

const PRODUCT = `${PRODUCT_NAME} in Archicad`
const SYSTEM_WORDS = { windows: 'Windows', macos: 'Mac' } as const
const SETUP = '[/app/cad](/app/cad)'
const CONNECTIONS = '[/app/profile#cad-connection](/app/profile#cad-connection)'

const ANSWER_FROM_HERE =
  '- a question about setting it up, whether it is connected, removing it or what it may change is answered from these lines, first and at once: ' +
  'one or two sentences with the link, no tool, no skill, no search'

function setUpLine({ switchedOn, systems }: CadStanding): string {
  if (!switchedOn) return `${PRODUCT}: an add-on for Archicad 25 to 30 that is not switched on for this office yet, so nobody here can set it up; the office's administrator can ask for it`
  if (systems.length === 0)
    return `${PRODUCT}: switched on, but no installation file lies here yet; where the office's IT has installed it, start Archicad and sign in there. ${SETUP} shows it`
  return (
    `${PRODUCT}: a window inside Archicad 25 to 30 with this chat beside the open model. The asker sets it up in a few minutes at ${SETUP}: ` +
    `load the file (${systems.map((system) => SYSTEM_WORDS[system]).join(', ')}), open it with Archicad closed, start Archicad, sign in there once`
  )
}

function computersLine(computers: NonNullable<CadStanding['computers']>): string {
  if (computers.length === 0) return `- the asker's computers: none is connected yet (${SETUP})`
  const said = computers.map(({ name, live }) => `${name ? `"${name.replace(/\s+/g, ' ').slice(0, 80)}"` : 'one without a name'} ${live ? 'connected right now' : 'set up, Archicad is not running there'}`)
  return `- the asker's computers: ${said.join(' · ')}`
}

const REMOVING =
  `- removing it: disconnect the computer at ${CONNECTIONS}; uninstall it with Archicad closed, on Windows under Settings, Apps, "${PRODUCT_NAME} for Archicad", ` +
  'on a Mac with `sudo "/Library/Application Support/WorkspacePanel/uninstall.sh"`. Models stay as they are'

const NEVER_BY_ITSELF = '- it never changes a model by itself: every change is shown first and waits for the asker to press yes'

const ONLY_WHAT_IS_SAFE =
  '- because the asker chose so, a change that Archicad tried out completely, that deletes nothing and can be taken back whole is carried out at once, read back and ' +
  'told; every other change is shown first and waits for the asker to press yes'

/** What the product is beside the CAD program, and how the asker stands with it: no search holds this. */
export function cadStandingLines(standing: CadStanding, reports = false): string[] {
  const { computers } = standing
  return [
    setUpLine(standing),
    ...(computers ? [computersLine(computers.slice(0, 5))] : []),
    reports ? ONLY_WHAT_IS_SAFE : NEVER_BY_ITSELF,
    REMOVING,
    ANSWER_FROM_HERE,
  ]
}
