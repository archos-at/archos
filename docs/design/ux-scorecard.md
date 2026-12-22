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

## What other vendors do better

| Practice | From |
|---|---|
| „Since your last visit“ as the first thing in a project | [Linear Pulse](https://linear.app/docs/pulse) |
| The revision on every row, superseded ones hidden by default | [Autodesk Docs](https://help.autodesk.com/cloudhelp/ENU/Docs-Files/files/file-folder-actions/View_Version_History_Docs.html), [Procore](https://support.procore.com/products/online/user-guide/project-level/drawings/tutorials/view-drawings) |
| A summary and three questions right after the upload | [NotebookLM](https://support.google.com/notebooklm/answer/16206563?hl=en) |
| Who checked an answer, and when | [Harvey](https://www.harvey.ai/blog/how-harvey-is-building-reviews-and-verification) |
| A finding handed over as an assigned issue | [Linear](https://linear.app/docs/assigning-issues) |
