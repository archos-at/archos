# The cluster program: `deploy/pulumi`

- You have no stack credentials: run `task infra:types` and `task infra:test`; the pull request's `infra-preview` job shows the plan. A changed manifest gets a case in `index*.spec.ts`, since a typecheck proves nothing about one.
- A Job that must finish before the apps roll is in their `dependsOn` and carries no `pulumi.com/skipAwait`.
- Change `imageName` and a PostgreSQL parameter in separate deploys: CNPG rolls a changed pod spec by switchover.
- The log shipper keeps 10% of info lines. A short-lived Job whose every line must arrive has its pod prefix in `UNSAMPLED_POD` (`src/platform/log-shipper.ts`).
- A service goes into Compose and Pulumi, or the pull request says why only one. Leave `secure:` values in `Pulumi.<stack>.yaml` alone.
