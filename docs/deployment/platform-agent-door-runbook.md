# Platform agent door runbook

## Switch it on, once per environment

1. In the WorkOS dashboard, register `https://<app-host>/api/platform/mcp` as a
   Resource Indicator, beside the office doors' two.
2. Create the feature flag `platform-agent-mcp`, off for all organizations.
3. Turn it on for the **GRID Platform organization** only. Targeting an office
   does nothing: the door refuses every other organization's token before it
   reads the flag.

No environment variable is needed. The door's URL is the origin of
`MCP_RESOURCE_URL` (or of `WORKOS_REDIRECT_URI`) plus `/api/platform/mcp`;
check it at `https://<app-host>/.well-known/oauth-protected-resource/api/platform/mcp`,
which answers 200 with that `resource`, or 503 while `WORKOS_AUTHKIT_DOMAIN` is unset.

## Connect a client

The URL is `https://<app-host>/api/platform/mcp`. When the browser opens to sign
in, pick the **GRID Platform** organization; a token issued in an office is
refused with 403.

```bash
claude mcp add --transport http workspace-platform https://<app-host>/api/platform/mcp
```
