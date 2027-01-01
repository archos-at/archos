# Browser renderer: `apps/browser-renderer`

Headless Chromium for the code runner. A run of the agent's `execute` tool writes ordinary Puppeteer
(`import puppeteer from "@cloudflare/puppeteer"; puppeteer.launch(env.BROWSER)`) to turn HTML and CSS
into a PDF, render a Mermaid diagram, or take a screenshot. This service is the browser behind that
call: one fresh `chrome-headless-shell` process per run, reached over the DevTools protocol (CDP),
with no network at all.
Turning it on: [`code-runner-runbook.md`](../../docs/deployment/code-runner-runbook.md).

## Fonts and Mermaid

Hanken Grotesk, the house face of the agent's PDFs (OFL-1.1, from the npm package
`@expo-google-fonts/hanken-grotesk` 0.4.3, Regular to SemiBold with italics, its licence in the image),
is asked for by name. Adobe's npm packages `source-sans` 3.52 and `source-code-pro` 2.42
(OFL-1.1, their licences ship in the image) are the fontconfig defaults for `sans-serif`, `system-ui`
and `monospace`. Mermaid 12.4 (MIT) is served to pages from the image only.

## Testing

```bash
task browser:install   # bun install --frozen-lockfile
task browser:test      # builds browser-renderer:test, then the guard suite and the container suite
task browser:test:guard                    # the guard suite alone, no container
NO_DOCKER=true BROWSER_RENDERER_CHROME=… task runner:test   # the code runner's suites against the renderer as a process
```
