import { createRovingFocus, definePrimitive, selects, spatialMove } from '@ui-sdk/core'

/** A field of icons that takes one Tab stop, its arrows following what lies beside what. */
export const iconChoices = definePrimitive({
  name: 'icon-choices',
  state: (): { focused: string | null } => ({ focused: null }),
  api: (context) => ({ roving: createRovingFocus(context, { slot: 'icon', key: 'focused', orientation: () => 'both', remember: false, move: spatialMove() }) }),
  slots: (slot) => ({
    root: slot({ attrs: () => ({ role: 'group' }) }),
    icon: slot<{ value: string }>({
      props: { value: 'string' },
      selects: selects({ focused: ({ key }) => [key, null] }),
      attrs: (state, part) => ({ type: 'button', tabindex: part.api.roving.tabIndex(state, part) }),
      on: { keydown: (event, { el, api }) => void (el && api.roving.keydown(event, el)) },
      bind: (el, part) => part.api.roving.bind(el, part),
    }),
  }),
})
