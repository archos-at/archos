# Domain cutover: moving every public host to the domain in `identity.json`

## Names used below

Run from the repository root. The two values are read, never typed, so this page holds no
domain of its own:

```bash
NEW=$(jq -r .domain packages/brand/identity.json)                                  # the new domain
base() { yq -r '.config | to_entries[] | select(.key | test(":baseDomain$")) | .value' "deploy/pulumi/Pulumi.$1.yaml"; }
OLD=$(base prod)                                                                   # the domain prod serves today
OLD_DEV=$(base dev)                                                                # dev.$OLD today
NEW_DEV="dev.$NEW"
```

## Third-party allowlists (additive, before the switch)

### Search engines

- After the switch and once the 301s are confirmed: in the `$OLD` property, Settings →
  **Change of Address** → `$NEW`. Then submit `https://$NEW/sitemap-index.xml` in the new
  property. Bing Webmaster Tools has the same in its Site Move tool.

## Order of operations

1. Create the Cloudflare zone for `$NEW` (registrar nameservers to Cloudflare; done: it shares
   the former zone's account and nameservers). Run `deploy/pulumi/scripts/check-cloudflare-token.sh
   --stack <stack>`: every zone `ok`, and its id printed. A zone it cannot see is fixed in Cloudflare
   by adding that zone to the token's Zone Resources; the token's value stays, so no config
   changes. Lower the TTL of the former zone's records to 300 s.
2. WorkOS, PostHog, Search Console: add the entries above.
3. Agents: nothing to announce; the former hosts keep serving them (above).

**Switch day, dev first, then prod after a day of dev running clean:**

4. **Prod only: the former zone's baseline needs nothing.** Earlier this step took `dns-www`,
   `dns-dmarc` and `dns-www-redirect` out of prod's state. The program now keeps them itself: when
   the baseline stack has a former zone, those three keep their names and values in the former zone
   (`_dmarc` from `formerDnsDmarc`), and the new zone's `www` and redirect are named with its zone as
   a suffix (`dns-www-$NEW`). When `formerBaseDomain` is retired later, rename the new zone's
   resources back with `aliases` in the same change, or Pulumi re-creates them under the old name.
5. Open a PR with the configuration changes above for that stack. Read its `pulumi preview`
   (CI posts it; `npm run preview` with stack credentials): expected are new records in the
   new zone, two `https-former-*` listeners and their certificates (three, with
   `https-former-platform-mcp`, where the platform MCP gateway runs, plus its A record in the
   former zone), two `former-*-redirect` HTTPRoutes and the `former-app-timeouts` policy, new hostnames on every listener, and changed env on the frontend, web, api and
   Langfuse pods. The former apex and `app.` records show no change. The only `DnsRecord`
   deletes are the former `s3.`, `langfuse.`, `qdrant.`, `cms.` (and on prod any other operator)
   hosts; a delete of the former apex, `app.`, `www`, `_dmarc` or the `www` redirect means
   `formerDnsZone*` or `formerDnsDmarc` is missing. `dns-www`, `dns-dmarc` and
   `dns-www-redirect` show no change; `dns-www-$NEW` and `dns-www-redirect-$NEW` are created.
6. Merge. CI rebuilds the `web` image with `PUBLIC_SITE_URL=https://$NEW` (the new
   `baseDomain` is part of its hash), and the deploy runs `pulumi up` (**live**). cert-manager
   issues the new certificates over HTTP-01 within minutes. The former hosts' listeners use new
   Secrets (`former-web-tls`, `former-app-tls`), so they fail TLS for those minutes too.
7. Check, from outside the cluster:
   ```bash
   curl -sI "https://$OLD/blog/?x=1"     | grep -iE '^(HTTP|location)'   # 301, location https://$NEW/blog/?x=1
   curl -sI "https://app.$OLD/projects"  | grep -iE '^(HTTP|location)'   # 301, location https://app.$NEW/projects
   curl -s  "https://$NEW/healthz"                                       # ok
   curl -s  "https://$NEW/" | grep -o '<link rel="canonical"[^>]*>'        # names https://$NEW/
   curl -s  "https://app.$NEW/.well-known/oauth-protected-resource/api/mcp" | jq .resource   # "https://app.$NEW/api/mcp"
   # An agent connected before the move: served, not redirected, under its own identifier.
   curl -s  "https://app.$OLD/.well-known/oauth-protected-resource/api/mcp" | jq .resource   # "https://app.$OLD/api/mcp"
   curl -si -X POST "https://app.$OLD/api/mcp" | grep -iE '^(HTTP|www-authenticate)'       # 401, resource_metadata on app.$OLD
   curl -s  "https://platform-mcp.$OLD/.well-known/oauth-protected-resource/langfuse/mcp" | jq .resource
   ```
   Sign in on `https://app.$NEW` (AuthKit's session cookie is per host, so everyone signs in
   once more), open a document preview (S3), connect an agent to the new URL.
8. Search Console Change of Address; PostHog replay regex, saved insights, alerts, destinations
   and the `piloti_deployment` variable (the PostHog table above); a release note for the move.

**Months later (the sunset):** the former hosts serve agents only until `formerBaseDomain` is
unset, so that is a decision, made on evidence: the gateway's access log (or the frontend's
traces) shows no request on `app.$OLD/api/*` or `platform-mcp.$OLD` for four weeks, or the
owner names the remaining offices and asks them to reconnect first. Then remove the former
entries from WorkOS (redirect URIs and resource indicators, re-reading each list before the
write) and PostHog, unset `formerBaseDomain`, and delete the former zone's records in
Cloudflare. Keep the domain registered. Permanent is the wrong default: it keeps a retired
brand's hosts, certificates and resource indicators alive forever for clients nobody can
count.

## Rollback

Before step 8 everything goes back by reverting the PR of step 5:

1. Revert the PR. The following `pulumi up` removes the new zone's records, listeners,
   certificates and redirect routes itself.
2. The former apex and `app.` records were never out of the state and need nothing. The
   former hosts the move deleted (`s3.` and the operator hosts) are re-created by the `up`.
   On prod the former zone's `www`, redirect and `_dmarc` were never touched either: the
   reverted config (`dnsZoneName` and `dnsDmarc` back) declares `dns-www`, `dns-dmarc` and
   `dns-www-redirect` with the values they kept, and the `up` deletes only the new zone's
   `dns-www-$NEW` and `dns-www-redirect-$NEW`.
3. WorkOS and PostHog need nothing: the old entries were never removed.

After step 8, Search Console's Change of Address can be withdrawn in the `$OLD` property,
but Google may already have moved results; treat it as the one step that is hard to undo.
