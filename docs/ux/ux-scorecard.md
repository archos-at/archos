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
phone, and the slowest is project files with 5.7 s. The axe rule `label-content-name-mismatch` (WCAG 2.5.3) fails on 19 of
the 34 cold pages, so `task local:measure` still ends in failure: the project switch, the account
menu, „Temporär“ and the folder cards carry a label that leaves out some of
their visible text.

### Real offices

PostHog, `customer_events` (our own offices left out), read on 22 December 2026.
There are few people behind each number: read them as cases, not as rates.

| Measure | Last 30 days | Last 90 days |
|---|---|---|
| First visit to first finished answer, median of those who got one | 31 min (3 people: 7 min, 31 min, 6 days) | 14.5 min (11 people) |
| … who got one within 10 minutes | 1 of 5 | 4 of 15 |
| … who never got one | 2 of 5 | 4 of 15 |
| Back on day 7 to 13 | 1 of 2 | 12 of 27 |
| … without asking a question | 1 of 2 | 5 of 27 |

First visits are the people whose first page and first sign-in fall together
(sign-ins are recorded since 20 October). The return counts everyone first seen
since 11 October at least 14 days ago, so some of them are older users.

p75 over 90 days, for pages with five or more CLS samples, and base knowledge
(three samples). The number of samples is in brackets.

| Page | CLS | LCP | INP |
|---|---|---|---|
| Project chat | 0.432 (111) | 2.1 s (126) | 160 ms (235) |
| Project files | 0.188 (80) | 2.1 s (85) | 176 ms (91) |
| Projects | 0.007 (31) | 2.2 s (60) | 132 ms (42) |
| Archive | 0.053 (25) | 2.1 s (24) | 504 ms (35) |
| Personal chat | 0.044 (25) | 2.8 s (39) | 72 ms (43) |
| Office shelf | 0.142 (11) | 2.7 s (11) | 144 ms (17) |
| Profile | 0.000 (8) | 1.4 s (7) | 64 ms (5) |
| Project setup | 0.183 (5) | 0.8 s (12) | 170 ms (10) |
| Base knowledge | 0.515 (3) | 2.4 s (1) | 176 ms (5) |

In the last 30 days only two pages have twenty samples: project chat (CLS 0.156,
LCP 2.6 s, INP 292 ms) and personal chat (0.044, 2.8 s, 72 ms).

**The page on a row is where the number was sent, not where the shift
happened.** The event names the element that moved most. Two of the three base
knowledge samples began in a project's files and chat, and the largest shift in
the worst one is the PDF page stack. Among samples over 0.1, that stack and its
sheet hold more shift than any other element (2.4 of 7.0). A cold load cannot
show it, because no document is open.

Still open from the same list: chat messages that move while a conversation is
open, a table row in an answer, and one jump of the whole page (`#main-content`)
about nine seconds after opening.

## What other vendors do better

| Practice | From |
|---|---|
| „Since your last visit“ as the first thing in a project | [Linear Pulse](https://linear.app/docs/pulse) |
| The revision on every row, superseded ones hidden by default | [Autodesk Docs](https://help.autodesk.com/cloudhelp/ENU/Docs-Files/files/file-folder-actions/View_Version_History_Docs.html), [Procore](https://support.procore.com/products/online/user-guide/project-level/drawings/tutorials/view-drawings) |
| A summary and three questions right after the upload | [NotebookLM](https://support.google.com/notebooklm/answer/16206563?hl=en) |
| Who checked an answer, and when | [Harvey](https://www.harvey.ai/blog/how-harvey-is-building-reviews-and-verification) |
| A finding handed over as an assigned issue | [Linear](https://linear.app/docs/assigning-issues) |
