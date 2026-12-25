# packages/brand: the corporate design

The one source for how the product looks and what it says in its public copy. The
website and the workspace UI read committed copies of the built files, so a token
or a brand string changes here and reaches every surface on the next sync.

## Workflow

1. Edit `tokens.json`, `identity.json` or a file in `css/`.
2. `node packages/brand/build-tokens.mjs`, which regenerates `dist/`.
3. `node packages/brand/sync.mjs`, which writes the app copies.
4. `node packages/brand/sync.mjs --check` must exit 0. CI runs it.

## Design rules (summary)

**German copy** (the product's public voice; fixed terms and which source wins: [`docs/brand-basis.md`](docs/brand-basis.md))

- Address people with "Sie". Gender with a colon: "Planer:innen".
- Short, plain sentences. Planning language, not AI jargon: say "Modell", "Planstand", "Baurecht", not "LLM", "Agent", "Reasoning".
- ARCHOS is a Workspace or a Plattform, never a tool or a copilot, never a "KI-Workspace". The name is set in capitals and without ™, and in code it is always `{name}` from `identity.json`.
- Statement headings end with a full stop ("Kontakt."). Questions end with a question mark. Item labels in a grid or list (heading-3: "Hosting in Wien") take none, as in the reference.
- No exclamation marks, no emoji. Buttons start with the verb ("Demo anfragen").
- Be precise rather than absolute: promise only what the system does. Every number has a source (Belegpflicht). Name no certificate that does not exist.

## Rules the checks hold

`bun run check` in `apps/website` runs `ci/checks/check_brand_rules.mjs`; the AI-tag rule reads `dist/`, so
`task website:verify` runs the check once more after `bun run build` with `--require-build`.
The rule functions are pinned by `ci/checks/check_brand_rules.test.mjs`.

## AuthKit

`authkit/authkit.css` is the hosted sign-in page in this design. WorkOS cannot read `tokens.css`, so it carries the literals; paste it into an environment's branding as global custom CSS (or set `customCssElements.authkitGlobal` through the WorkOS API). Run `node packages/brand/authkit/build.mjs` and paste `dist/authkit.css`. It needs the TwoColumn sign-in layout with the content panel on the right and custom HTML `<div class="panel-photo"></div>`. Only sign-in and sign-up get that layout: the other steps (organization selection, MFA, magic code, e-mail verification) render the form column alone, and the stylesheet centres it. `https://<authkit domain>/ui-previews/organization-selection` (also `mfa-enrollment`, `auth-methods`) renders a step with the environment's CSS and no account, for checking a change. Staging has it; Production gets it at the rebrand. AuthKit loads only Google Fonts, so the type falls back to system sans there.
