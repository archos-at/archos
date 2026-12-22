# UX scorecard

How we rate the workspace, so a change can be shown to have helped. Improve the
lowest score with the biggest effect, measure again, then have reviewers who saw
neither the change nor the old scores rate it afresh.

## The rubric

Each aspect gets 0 to 10. 5 means the task gets done with detours, 8 means a
daily user has no complaint, 10 means it beats the best tool they know.

| # | Aspect | The question |
|---|---|---|
| 1 | First success | Does a new architect get a useful result in ten minutes, unaided? |
| 2 | Finding the way | Is it clear where I am, what is here and where a thing lives? |
| 3 | Asking | Is a question easy to put, and the answer easy to check? |
| 4 | Documents | Can I file, find, open and compare documents as fast as in my old tool? |
| 5 | Speed and calm | Does it answer at once, and does nothing jump? |
| 6 | Words | Does each label say what happens, in the office's language? |
| 7 | Empty and broken | Does an empty, failed or offline page say what to do next? |
| 8 | Phone | Does the work on site get done with one hand? |
| 9 | Accessibility | Keyboard, screen reader, contrast, target size |
| 10 | Craft | Does it look and move like one product? |
| 11 | Working together | Do two people see the same state and hand work over? |
| 12 | Fit | Does it match how a planning office works? |

## Baseline, December 2026

Four independent reviewers used the running app on the local stack, with the
rubric and no list of known faults. „–“ is an aspect they did not observe.

| Reviewer | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| First-time architect | 3 | 4 | 5.5 | 6 | 6 | 4 | 4 | 6.5 | 6 | 6.5 | 4 | 4 |
| Daily user | 5 | 5 | 5 | 5 | 5 | 4 | 4 | 6 | 5 | 7 | 4 | 5 |
| Phone and accessibility | 5 | 4.5 | 7 | 5.5 | 6.5 | 6 | 5.5 | 5 | 6.5 | 7 | – | 5 |
| Compared with other vendors | 5 | 5 | 6.5 | 5 | 5 | 4.5 | 5.5 | 6.5 | – | 7 | 4.5 | 5.5 |

Three of the four named the same worst flaw: a project had no place that shows
what is new and what is open. The daily user named another: one fact shown with
different numbers in different places.

## What we measure

| Measure | Target | Where |
|---|---|---|
| Layout shift (CLS) | 0.1 or less at p75 | `task local:measure`; PostHog web vitals |
| Largest paint (LCP) | 2.5 s or less at p75 | the same |
| Serious accessibility faults | 0 | `task local:measure` (axe) |
| Sideways scroll on a phone | 0 px | `task local:measure` |
| Time to the first checked answer | median under 10 min | PostHog |
| Return without asking a question | rising | PostHog retention |

`task local:measure` slows the processor four times, so its LCP compares runs
with each other and does not stand for a customer's.

## After, 22 December 2026

### Rated afresh

Two reviewers who saw neither the changes nor the old scores used the running
app, at c0b9da25 (a working day, aspects 2 to 12) and at c6c5bfda (the first ten
minutes of an owner and of an invited colleague). The baseline row is the daily
user's; its first success is the first-time architect's.

| | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Baseline | 3 | 5 | 5 | 5 | 5 | 4 | 4 | 6 | 5 | 7 | 4 | 5 |
| A working day | – | 6.5 | 8 | 6 | 7.5 | 7 | 7 | 6 | 7.5 | 7.5 | 6 | 6.5 |
| First ten minutes, owner | 6 | – | – | – | 7 | 6 | 6 | 6.5 | – | – | – | – |
| First ten minutes, invited colleague | 4 | – | – | – | – | – | – | – | – | – | – | – |

The worst that is left, lowest score first:

- **Invited colleague:** is told to create a first project although the office
  has one. The invitation names no project, the default project role cannot ask,
  and nothing says that somebody was added.
- **Files step of a new project:** a refused file is reported behind the window,
  and the drop area speaks of folders only.
- **After the files are read:** the main button leads to more than thirty fields
  instead of the first question.
- **Phone:** Back from a source shows the finished setup, not the answer.

### Layout shift on the local stack

CLS with the processor slowed four times. „Start“ is the state before #2896.
„Before“ and „now“ are `develop` on 22 December without and with #2911, measured
one after the other with the same command. „–“ was not measured.

| Page | Desktop: start | before | now | Phone: start | before | now |
|---|---|---|---|---|---|---|
| Project mail, no mail yet | 0.255 | 0.223 | 0 | – | 0.147 | 0.001 |
| Project mail, eight mails | – | 0.004 | 0.004 | – | 0.044 | 0 |
| Automation, no task yet | 0.078 | 0.037 | 0 | 0.198 | 0.109 | 0.004 |
| Automation, three tasks | – | 0 | 0 | – | 0.050 | 0.004 |
| Personal shelf | 0.055 | 0.001 | 0.001 | 0.182 | 0 | 0 |
| Office shelf | 0.052 | 0.003 | 0.001 | 0.119 | 0 | 0 |
| Project files | 0.037 | 0 | 0 | 0.063 | 0 | 0 |
| Project settings | 0.036 | 0.017 | 0.017 | 0.066 | 0 | 0 |
| Project members | 0.032 | 0 | 0 | 0.066 | 0 | 0 |
| Project chat | 0.009 | 0.022 | 0.022 | 0.024 | 0.019 | 0.019 |
| Base knowledge | – | 0 | 0 | 0.063 | 0 | 0 |
| A PDF opening (`/dev/pdf-passage`) | – | 0.694 | 0.012 | – | – | – |

The start was measured with another script, which did not say whether a project
was empty; the mail and automation rows are matched by their size, and the 0.255
of mail was recorded without its device. The other pages are at 0.003 or less.
Clicking through seven pages on the desktop shifts 0.004 at most.

What moved, and what holds it now:

- **Mail:** the page learned after its first paint that a project had never
  received mail, and took its filter away. The server now sends the address with
  the page.
- **Automation:** „Neue Aufgabe“ arrived under the title on a phone, and the
  list shrank from its skeleton while the runs travelled with it.
- **PDF:** the pages were drawn before the first one had said its size, in the
  middle of the window, and jumped to the top. The placeholder now stays until
  the size is known.

**Not at the target.** LCP with the slowed processor did not improve: the
median page went from 3.7 to 3.8 s on the desktop and from 3.6 to 3.4 s on the
phone, and the slowest is project files with 5.7 s.

### Time until a press answers

The office shelf with 360 folders and 2,000 plans, 200 rows on screen, 1536 px,
the processor slowed four times, one to three presses each:

| Press | before | now |
|---|---|---|
| Open a folder's menu | 904 to 984 ms | 256 to 304 ms |
| Close it by a press outside | 360 to 376 ms | 112 to 136 ms |
| Open „Mehr“ | 736 ms | 224 ms |

An open menu, select or dialog blocked the page through styles on `<body>` that
every element inherits, so the browser styled the whole page twice per opening.
The time grew with the page, not with the menu. `page-behind.css` keeps those
styles on `<body>`.

The same shelf as a list, the median of three presses. The second number is when
the rows show it:

| Press | before | now |
|---|---|---|
| Sort by name | 624, 1745 ms | 224, 1802 ms |
| Sort by size | 520, 1585 ms | 256, 1265 ms |
| Sort by date | 744, 1773 ms | 232, 1119 ms |
| Start selecting | 944, 924 ms | 208, 875 ms |
| Tick a file | 552 to 600, 532 to 585 ms | 160 to 280, 151 to 253 ms |
| End selecting | 816, 826 ms | 296, 813 ms |
| Open a file | 1088, 1154 ms | 760, 784 ms |

A level that is only partly loaded keeps its rows and their order until the
server has sorted all of it, so the rows of a sort come no sooner than the
server's answer.

Every row was drawn again on every press, because a few values handed to all of
them were built anew each time. `level-redraw.spec.tsx` fails when that comes
back. Opening a file is still too slow: the browser styles the whole page once
more, and what causes it is not known yet.

### Real offices

Customer numbers stay in PostHog. All three measures read `customer_events`,
which leaves our own offices out:

| Measure | Query |
|---|---|
| First visit to first finished answer | per person, the first `user_signed_in` to the first `answer_completed` or `answer_finished` with `outcome` `ok`; count only people whose first `$pageview` falls together with that sign-in |
| Week 1 return | per person, any `$pageview` on day 7 to 13 after the first one; without a `chat_message_sent` in those days it is a return without a question |
| CLS, LCP, INP per page | p75 of `$web_vitals_CLS_value`, `_LCP_value` and `_INP_value` on `$web_vitals`, by `$pathname` with the ids taken out, always beside the number of samples |

**The page on a `$web_vitals` row is where the number was sent, not where the
shift happened.** Read `$web_vitals_CLS_event`: `attribution.largestShiftTarget`
names the element and `navigationURL` the page it began on. That is how the PDF
page stack was found; a cold load cannot show it, because no document is open.

Found while reproducing that list, in the running app at 1536 × 825: opening an
existing chat counted 0.823 and now counts 0. The number was wrong,
not the page: the full-screen loading overlay fades out the same way in both,
but with `popLayout` the browser counted it as a shift.

Found and not fixed yet: with a collapsed rail the server draws it open, and
`#main-content` jumps 208 px (0.135).

Not reproduced, so not touched: a chat message that moves by about half the
window's width late in a session, `#main-content` moving by half the window,
and a row of the norm table in base knowledge (not, as first written
here, a table in an answer).

## What other vendors do better

| Practice | From |
|---|---|
| „Since your last visit“ as the first thing in a project | [Linear Pulse](https://linear.app/docs/pulse) |
| The revision on every row, superseded ones hidden by default | [Autodesk Docs](https://help.autodesk.com/cloudhelp/ENU/Docs-Files/files/file-folder-actions/View_Version_History_Docs.html), [Procore](https://support.procore.com/products/online/user-guide/project-level/drawings/tutorials/view-drawings) |
| A summary and three questions right after the upload | [NotebookLM](https://support.google.com/notebooklm/answer/16206563?hl=en) |
| Who checked an answer, and when | [Harvey](https://www.harvey.ai/blog/how-harvey-is-building-reviews-and-verification) |
| A finding handed over as an assigned issue | [Linear](https://linear.app/docs/assigning-issues) |
