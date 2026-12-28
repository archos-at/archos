/** Runs in the page: a button says that it is at work, a label follows the ticks, a change shows the way to keep it, and what is not there yet is asked for. */
export const PAGE_SCRIPT = `
const all = (what, within = document) => [...within.querySelectorAll(what)]
addEventListener('pageshow', (event) => event.persisted && location.reload())
document.addEventListener('submit', (event) => {
  const button = event.submitter
  if (!button?.dataset.busy) return
  if (button.ariaBusy) return event.preventDefault()
  button.ariaBusy = 'true'
  button.textContent = button.dataset.busy
  if (button.dataset.still) setTimeout(() => (button.textContent = button.dataset.still), 4000)
})
document.addEventListener('change', ({ target }) => {
  for (const button of all('[data-counts]', target.form ?? document)) {
    const count = all('input[name=folder]:checked', target.form).length
    button.textContent = (button.dataset[count === 0 ? 'none' : count === 1 ? 'one' : 'many'] ?? '').replace('#', count)
  }
  for (const bar of all('[data-changed]', target.form ?? document)) bar.hidden = false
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
  if (place.querySelector('[data-again]')) setTimeout(ask, 1500, place)
}
all('[data-later]').forEach(ask)
`
