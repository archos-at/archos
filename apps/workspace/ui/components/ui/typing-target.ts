/** Whether a key pressed here is being typed into the control, so no shortcut may take it. */
export const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

type Pressed = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'defaultPrevented' | 'getModifierState'>

/** AltGr writes „@“ with Ctrl and Alt down on Windows; Option writes it with Alt down on a Mac. */
const writesWithModifier = (event: Pressed): boolean =>
  event.getModifierState('AltGraph') || (event.altKey && !event.ctrlKey && !/^[a-z0-9]$/i.test(event.key))

export const startsText = (event: Pressed): boolean => {
  const scrollsOrPresses = event.key === ' '
  if (event.defaultPrevented || event.metaKey) return false
  if ((event.ctrlKey || event.altKey) && !writesWithModifier(event)) return false
  return event.key === 'Dead' || event.key === 'Process' || (!scrollsOrPresses && [...event.key].length === 1)
}
