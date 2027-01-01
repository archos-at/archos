# CI environments and secrets

A job's secrets live in an environment limited to the branches that may read them. A secret still on the
repository is read as before, and by a workflow on any branch.

| Environment | Deployment branches | Secrets |
|---|---|---|
| `image-release` | `develop` | `IMAGE_BUILDER_CA`, `IMAGE_BUILDER_CERT`, `IMAGE_BUILDER_KEY`, `COSIGN_PRIVATE_KEY`, `COSIGN_PASSWORD` |
| `release-translate` | `develop` | `OPENROUTER_API_KEY` |
| `release-bot` | `develop` | `RELEASE_PAT` |
| `posthog-upload` | `develop` | `POSTHOG_CLI_API_KEY` |
| `claude` | `develop` | `CLAUDE_CODE_OAUTH_TOKEN` |
| `staging` | `develop` | `PULUMI_ACCESS_TOKEN`, `INBOUND_MAIL_TEST_ADDRESS`, `POSTHOG_CLI_API_KEY`, `WORKOS_API_KEY_STAGING` |
| `production` | `develop`, `prod` | `PULUMI_ACCESS_TOKEN`, `INBOUND_MAIL_TEST_ADDRESS`, `POSTHOG_CLI_API_KEY` |

The preview of a pull request reads `PULUMI_PREVIEW_TOKEN` from the repository, and in a private repository
refuses to run without it. `DEPENDABOT_MERGE_TOKEN` stays a Dependabot secret.

## Limit the environments

```bash
repo=repos/archos-at/archos
for env in image-release release-translate release-bot posthog-upload claude staging production; do
  gh api -X PUT "$repo/environments/$env" -F 'deployment_branch_policy[protected_branches]=false' \
    -F 'deployment_branch_policy[custom_branch_policies]=true' >/dev/null
  gh api -X POST "$repo/environments/$env/deployment-branch-policies" -f name=develop >/dev/null
done
gh api -X POST "$repo/environments/production/deployment-branch-policies" -f name=prod >/dev/null
# Each of the seven must list develop, and production prod too; nothing else.
for env in image-release release-translate release-bot posthog-upload claude staging production; do
  echo "$env: $(gh api "$repo/environments/$env/deployment-branch-policies" --jq '[.branch_policies[].name] | join(" ")')"
done
```

## Move the secrets

The image signing key is new, not moved: [Image signatures](image-signing.md#turn-it-on) creates it and sets
`image-release:COSIGN_PRIVATE_KEY` and `image-release:COSIGN_PASSWORD`.

The builder's client certificate, once [the builder runs](ci-release-runners.md#switch-it-on):

```bash
for pair in ca.crt:IMAGE_BUILDER_CA tls.crt:IMAGE_BUILDER_CERT tls.key:IMAGE_BUILDER_KEY; do
  kubectl -n ci-buildkit get secret buildkit-client-tls \
    -o go-template="{{index .data \"${pair%:*}\" | base64decode}}" | gh secret set "${pair#*:}" --env image-release
done
```

The others. GitHub never shows a value again, so take each from where it was issued; `gh` asks for it.
`INBOUND_MAIL_TEST_ADDRESS` and `WORKOS_API_KEY_STAGING` were set nowhere on 1 January 2027; leave out what
has no value.

```bash
for pair in release-translate:OPENROUTER_API_KEY release-bot:RELEASE_PAT posthog-upload:POSTHOG_CLI_API_KEY \
            claude:CLAUDE_CODE_OAUTH_TOKEN \
            staging:PULUMI_ACCESS_TOKEN staging:POSTHOG_CLI_API_KEY \
            staging:INBOUND_MAIL_TEST_ADDRESS staging:WORKOS_API_KEY_STAGING \
            production:PULUMI_ACCESS_TOKEN production:POSTHOG_CLI_API_KEY \
            production:INBOUND_MAIL_TEST_ADDRESS; do
  echo "${pair#*:} for ${pair%:*}"
  gh secret set "${pair#*:}" --env "${pair%:*}"
done
gh secret set PULUMI_PREVIEW_TOKEN   # the repository's: a pull request's preview, which a private one refuses without
```

Then, and only for what an environment now holds, delete the repository's copy:

```bash
for name in OPENROUTER_API_KEY RELEASE_PAT POSTHOG_CLI_API_KEY CLAUDE_CODE_OAUTH_TOKEN PULUMI_ACCESS_TOKEN; do
  gh secret delete "$name"
done
```
