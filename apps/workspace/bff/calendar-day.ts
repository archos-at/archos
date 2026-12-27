import { z } from 'zod'

/** A day that exists. `Date.parse` takes 31 February and answers 3 March. */
export const calendarDaySchema = z.iso.date('Not a day that exists. Send it as YYYY-MM-DD.')
