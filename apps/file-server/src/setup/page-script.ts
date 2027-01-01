/** Runs in the page: a button says that it is at work, a change shows the way to keep it, and what is not there yet is asked for. */
export const PAGE_SCRIPT = `
const all = (what, within = document) => [...within.querySelectorAll(what)]
const meet = () => {
  const meeting = document.querySelector('.meeting')
  meeting.hidden = false
  document.querySelector('.page').inert = true
  meeting.focus()
  return meeting.querySelector('p')
}
const fill = (place) => {
  const bar = place.querySelector('progress')
  const mark = place.parentElement.querySelector('.mark')
  if (bar) mark?.style.setProperty('--read', bar.hasAttribute('value') ? bar.value / bar.max : 0)
  else if (!place.querySelector('[data-again]')) mark?.style.setProperty('--read', 1)
}
addEventListener('pageshow', (event) => event.persisted && location.reload())
document.addEventListener('submit', (event) => {
  const button = event.submitter
  if (!button?.dataset.busy) return
  if (button.ariaBusy) return event.preventDefault()
  button.ariaBusy = 'true'
  const places = [button]
  if ('meets' in button.dataset) places.push(meet())
  const say = (words) => places.forEach((place) => (place.textContent = words))
  say(button.dataset.busy)
  if (button.dataset.still) setTimeout(say, 4000, button.dataset.still)
})
document.addEventListener('change', ({ target }) => {
  for (const bar of all('[data-changed]', target.form ?? document)) bar.hidden = false
  for (const note of all('[data-saved]')) note.hidden = true
})
document.addEventListener('toggle', ({ target }) => {
  if (!target.open) return
  target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  target.querySelector('input:not([type=checkbox])')?.focus({ preventScroll: true })
}, true)
const ask = async (place) => {
  const answer = await fetch(place.dataset.later).catch(() => null)
  if (!answer?.ok) return
  const before = place.querySelector('progress')?.value
  place.innerHTML = await answer.text()
  const bar = place.querySelector('progress')
  if (bar && before > 0) {
    const now = bar.value
    bar.value = before
    bar.offsetWidth
    bar.value = now
  }
  fill(place)
  if (place.querySelector('[data-again]')) setTimeout(ask, 1500, place)
}
all('[data-later]').forEach(ask)
`
