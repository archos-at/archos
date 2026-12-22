# Retiring the former domain

Both stacks serve the brand's domain; `formerBaseDomain` keeps the old hosts alive for agents that still call them.
Unset it once the gateway's access log shows no request on the old `app.` host's `/api/*` or the old `platform-mcp.`
host for four weeks, or once the owner has asked the offices that remain to reconnect.

1. Remove the old entries from WorkOS (redirect URIs and resource indicators) and from PostHog. Re-read each list
   before you write it: the write replaces the whole list.
2. Unset `formerBaseDomain` on the stack. On prod, rename the new zone's `dns-www-<zone>` resources back with
   `aliases` in the same change, or Pulumi creates them a second time under the old name.
3. Delete the old zone's records in Cloudflare. Keep the domain registered.
