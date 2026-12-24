import { z } from 'zod'
import { elementsChosen, ifcGlobalId, openModelNamed } from './wire'

export const MOST_SHOWN = 2_000
const groupColor = z.string().regex(/^#[0-9a-f]{6}$/i).default('#d92d20')

export const cadShowInputSchema = z.strictObject({
  mode: z.enum(['highlight', 'select', 'clear']).default('highlight'),
  groups: z
    .array(
      z.strictObject({
        color: groupColor,
        guids: z.array(z.guid()).max(MOST_SHOWN).default([]),
        ifcGlobalIds: z.array(ifcGlobalId).max(MOST_SHOWN).default([]),
      })
    )
    .max(8)
    .default([])
    .describe('Elements by colour. `highlight` paints them and dims the rest, `select` selects them all, `clear` needs none.'),
  zoom: z.boolean().default(true),
  window: z.enum(['current', 'plan', '3d']).optional(),
})
export type CadShowInput = z.infer<typeof cadShowInputSchema>

/** Ends what an earlier answer painted without moving the person's view: `clear` would take it back to before that answer. */
export const COLORS_REMOVED_VIEW_KEPT: CadShowInput = { mode: 'highlight', groups: [], zoom: false }

/** What reaches the connector: the person's own press or an agent's `zoom: true` moves their view to the elements; anything else paints where they look. */
export const cadShowCallSchema = cadShowInputSchema.extend({ bringsIntoView: z.boolean().default(false) })
export type CadShowCall = z.infer<typeof cadShowCallSchema>

const shownGroupSchema = z
  .strictObject({
    color: groupColor,
    ...elementsChosen,
    guids: z.array(z.guid()).max(MOST_SHOWN).optional().describe('Archicad element GUIDs.'),
    ifcGlobalIds: z.array(ifcGlobalId).max(MOST_SHOWN).optional().describe('IFC GlobalIds, as bim-model-query and a check name elements.'),
  })
  .refine(({ color: _color, ...chosen }) => Object.values(chosen).some((one) => one !== undefined), 'Say which elements: `types`, `stories`, `where`, `guids`, `ifcGlobalIds` or `selected`.')
export type CadShownGroup = z.output<typeof shownGroupSchema>

export const cadShowRequestSchema = cadShowInputSchema.extend({
  ...openModelNamed,
  groups: z
    .array(shownGroupSchema)
    .max(8)
    .default([])
    .describe('Elements by colour, each group by what its elements have in common: all doors is `types: ["Door"]`. `clear` needs none.'),
  again: z.guid().optional().describe('An earlier answer: shows what it showed; `groups` then stay empty.'),
  zoom: z
    .boolean()
    .optional()
    .describe(
      '`true` takes the person to the elements: Archicad opens `window` and the story that holds them and frames them, so the ' +
        'window, story and zoom they had are replaced until the highlight is cleared. Without it nothing moves: Archicad paints ' +
        'what their window and story show, and the rest is found and not shown.'
    ),
  window: z
    .enum(['current', 'plan', '3d'])
    .optional()
    .describe('Where `zoom: true` takes them: `current` (default) the window they have open, `plan` the floor plan of the elements’ story, `3d` the 3D window.'),
})
export type CadShowRequest = z.output<typeof cadShowRequestSchema>
