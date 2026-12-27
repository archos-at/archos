# The platform MCP gateway (ADR-0154)

## Turning it on

### 1. WorkOS, once per environment

1. **MCP auth, CIMD and DCR** are on already if the agent doors work.
2. **Register the resource indicator**: `https://platform-mcp.<baseDomain>/*`.
   A path wildcard covers every route the gateway serves now or later. A
   wildcard cannot be the default indicator, so leave the default as it is.
3. **Add the `roles` claim to the JWT template** (Authentication → Sessions →
   JWT template), merged into whatever the template already holds:

   ```json
   { "roles": {{ organization_membership.roles }} }
   ```

   Without it every request is refused with 403 and nothing more. Check what
   the template produces before relying on it (step 4 of
   [the first-deploy checks](#first-deploy-checks)).
4. **Look up the platform organization's WorkOS id** (`org_…`, under Organizations,
   the platform organization's page). That is the WorkOS id, not `platformOrgExternalId`.

### 2. The stack

```bash
pulumi config set          mcpGatewayEnabled       true
pulumi config set          mcpGatewayPlatformOrgId org_...
```

With `dnsEnabled` the record is written for you. Otherwise point
`platform-mcp.<baseDomain>` at the Envoy Gateway address by hand, as for the
other hosts.

## First-deploy checks

1. **The file loads.** `kubectl -n <ns> logs deploy/platform-mcp-gateway` shows
   no config error, and the pods are ready (readiness waits for AuthKit's JWKS).
   The specs hold the file against agentgateway's JSON schema; this is the
   binary's own check.
2. **The challenge names the metadata.**

   ```bash
   curl -si -X POST https://platform-mcp.<baseDomain>/langfuse/mcp | grep -i www-authenticate
   curl -s https://platform-mcp.<baseDomain>/.well-known/oauth-protected-resource/langfuse/mcp
   ```

   The first must name `resource_metadata="https://platform-mcp.<baseDomain>/.well-known/oauth-protected-resource/langfuse/mcp"`.
   The second must give `resource` as the route URL and `authorization_servers`
   as the AuthKit issuer.
3. **Langfuse answers, not 403.** List the tools through a signed-in client (or
   MCP Inspector). The list is `LANGFUSE_PLATFORM_TOOLS` plus the trace
   tools `mcpGatewayLangfuseTraceOrgs` allows (`langfuseTools` in
   `deploy/pulumi/src/platform/mcp-gateway.ts`): no `listScores`, `listComments`,
   `createTextPrompt` or `createEvaluator`. A
   configuration tool missing from it was renamed in this Langfuse version;
   name the new tool in the list, after checking it reads no trace. A 403 from Langfuse itself means the `Host` rewrite did not
   reach it. Then set `LANGFUSE_MCP_ALLOWED_HOSTS=langfuse-web` on
   `langfuse-web` instead, and record which one held here and in ADR-0154.
4. **The token carries the role.** Decode a gateway token (the client's, or one
   from MCP Inspector) and check that `roles` is a list of slugs that includes
   `org-platform-owner`, and that `aud` is the route URL. A list of objects
   instead of slugs means the rule in `admissionRule` must change.

## Operating it

- **Off**: `mcpGatewayEnabled=false` removes the listener, record, route,
  Deployment and NetworkPolicies. Port-forward to Langfuse's MCP endpoint
  meanwhile.
