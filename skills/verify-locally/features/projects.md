# Projects

A member creates a project from the project overview, names it, and lands in
its setup, where the agent takes over the intake. The project then has its own
card in the overview.

## Sub-features

- `overview-open` opens the project overview from each entry point.
- `project-create` creates a project with a name only.
- `first-steps` leads a person who sees no project to the create dialog.
- `project-starters` offers up to three questions about the uploaded files in the project's empty chat, until the person has written there.
- `project-listed` shows the new project as a card in the overview.

## How to get to it (user POV)

- Open `/app/projects`: the overview opens as a window over the shell.
- The product name at the top of the sidebar, a link named `… — all projects`.
- The command palette (Ctrl+K): `All projects`, `New project`.
- The keys `g` then `p`.
- `/app/projects?new=1` opens the create dialog directly.

## Driving it with agent-browser

Preconditions:

- No project named `Verify Wohnhaus` exists (`curl … /api/projects`).

- **Open the overview.** `agent-browser open http://localhost:3000/app/projects`, then `agent-browser wait '[data-testid="project-overview-window"]'`. A dialog named `Project overview` shows; a fresh office shows `Start your first project`.
- **Open the create dialog.** `agent-browser find role button click --name "New project"`. A dialog titled `New project` opens, focus in `Project name`.
- **Name it.** `agent-browser find label "Project name" fill "Verify Wohnhaus"`. `Create project` becomes enabled.
- **Create.** `agent-browser find role button click --name "Create project"`, then `agent-browser wait --url '**/setup'`. The URL is `/app/projects/<uuid>/setup` and `[data-testid="intake-setup"]` or `[data-testid="intake-none"]` shows.
- **First steps.** With no project, `/app` shows `[data-testid="first-steps"]` and no tour; its `Create the first project` opens the same dialog.
- **First questions.** Needs the file service and a model key. After an upload the setup goes on to `[data-step="reading"]` by itself; the project's chat then shows `[data-testid="project-starters-reading"]`, later `[data-testid="project-starters"]`, and a click on a button fills the message field with the whole question.
- **Side effect.** `curl -s -H "cookie: wos-session=$COOKIE" http://localhost:3000/api/projects` lists `Verify Wohnhaus`.
- **Listed.** `agent-browser open http://localhost:3000/app/projects`, then `agent-browser wait '[data-testid="project-overview-card"]'`: a card reads `Verify Wohnhaus`.

## Gotchas

- `/app/projects` renders nothing of its own; the window is the shell's. Closing it (Escape, the backdrop, the ×) navigates to `/app`, which sends a person with no recent place on to a new personal chat.
- There is no toast on success: the redirect is the signal.
- On a stack Bombadil explored, projects with names of random characters exist beside yours; match yours by its name.
- `Closed` in the state toggle makes an outcome and an end month required.

Explore from: `/app/projects`.
