# Project mail to production: the owner's runbook

## Prod: one promotion (owner decision, 2026-11-14)

**After the job is green, gates included:**

1. The owner switches `inbound-mail` on in WorkOS Production for all
   organizations (§9). Not before: until then the frontend shows no address,
   so no address exists that could bounce while subaddressing is still being
   switched on. **Done 2026-11-14.**
2. `kubectl -n grid rollout status deploy/clamav --timeout=30m` (§6's checks).
   Not ready after that: freshclam's log, §6.
3. A test-office address into the `production` environment's secret
   `INBOUND_MAIL_TEST_ADDRESS` (GitHub → Settings → Environments), so the next
   deploy runs G3; or run `signed --run` by hand now (§8's shell).
4. The gates no deploy can run, on the live system: G0's test mail, G1, G2,
   G5, G6's verdicts, G9 (§8, Phase B), recorded in `kubernetes.md` §3c. B1's
   check of the Worker's `LANDING_URL`.

**If the job fails:** at the forwards' preview guard, the shared address is not
verified (click its mail, re-run). At the subaddressing step, B2 has happened:
leave the WorkOS flag off, set `inboundMailPaused: "true"` (or
`inboundMailEnabled: "false"`) and decide D1 again; never onboard the apex.
At a gate, the summary names the check; leave the flag off until it is green.
Rollback, fastest first: the WorkOS flag off, then the pause, then
`inboundMailEnabled: "false"` (§10).

## 4. Cloudflare: what Pulumi cannot do for you

- [ ] **Do not** add the `postmaster@`/`abuse@` rules or switch subaddressing on
  in the dashboard. Rules made by hand beside Pulumi's are two rules for one
  pattern (only the first in the list acts), and the dashboard's Email Routing
  page for `archos.tech` may offer only "Get started" / "Onboard domain",
  which on that apex either fails with error 2008 or, in the flow that offers
  to delete the existing MX, takes the company's mail away from Google.

## 5. Secrets

```bash
KEY_ID="mi-$(date +%Y-%m)"            # [A-Za-z0-9._-]{1,64}; the month makes a rotation's successor obvious
SECRET="$(openssl rand -base64 32)"    # 32 random bytes, base64 with padding: what assertSigningKeys and the BFF require
esc env set "matthiasbigl/$ENV" "pulumiConfig.$P:inboundMailSigningKeys" "{\"$KEY_ID\":\"$SECRET\"}" --secret --string
unset SECRET
echo "$KEY_ID"                         # note it for the record of runs; it is not secret
```

## 8. The launch gates, as a test protocol

Set up once, in the shell of §3 (in `deploy/pulumi`, with `P`, `ENV` and `STACK`
set), and close it afterwards:

```bash
export CLOUDFLARE_API_TOKEN=<the read-only token of §4>
export INBOUND_MAIL_ZONE_ID=<the D1 zone id>        # (a): the prod stack's dnsZoneId
export INBOUND_MAIL_ACCOUNT_ID=<the Cloudflare account id>   # dashboard → the account → Overview
export INBOUND_MAIL_DOMAIN=inbox.<domain>
export INBOUND_MAIL_WORKER=inbound-mail-prod         # the stack output inboundMailWorker, without " (paused)"
export INBOUND_MAIL_APP_ORIGIN=$(pulumi stack output appUrl --stack "$STACK")
export INBOUND_MAIL_TEST_ADDRESS=<the test project's address>
export INBOUND_MAIL_KEY_ID=<the keyid of step 5>
export INBOUND_MAIL_SIGNING_KEY=$(pulumi config get inboundMailSigningKeys --stack "$STACK" | jq -r --arg k "$INBOUND_MAIL_KEY_ID" '.[$k]')
export INBOUND_MAIL_APEX_MX=<(a): none, (b): smtp.google.com>
export INBOUND_MAIL_DMARC="$(pulumi config get inboundMailDmarc --stack "$STACK")"   # (a): dnsDmarc instead
bun scripts/inbound-mail-smoke.ts plan                # every gate's steps; sends nothing
```

### Phase B: live, test office only

| Gate | Do | Expect | If not |
|---|---|---|---|
| **G4**, second half | wait for G4's real mail | It arrives in the test project when the sending server retries (minutes to an hour) | Check the Activity log and section 10 |
| **G1** | From a mailbox of a domain that signs DKIM (the company's Google Workspace does), send a mail with one PDF to the test address. Once from a member of the test project with write rights, once from someone outside the office | The member's mail is **filed directly**: its text in an E-Mail-Verlauf, the PDF in the suggested folder; the member gets the notice „Ihre E-Mail an „…“ wurde direkt abgelegt“, „Niemand hat sie angesehen: …“ (`inbound_mail.decided`, variant `direct`). The outsider's waits in the E-Mail-Eingang, „Domain bestätigt“ (`*_verified`), with the signed headers in its details | Waits although sent by a writer: open its details; the sender rule (`inbound-mail.md`, "The sender rule") names the reason, usually a domain that does not sign or a Bcc to someone else |
| **G2** | Dashboard: Workers & Pages → Create → a Worker whose code is `export default { async email() { throw new Error("gate"); } }`. Email Routing → Routing rules → Create address: **the test address itself** → Send to a Worker → that Worker (a rule for the full subaddress wins over the base rule). Send a mail to the test address. Then delete that rule, and later the throwaway Worker | The sender's server reports a temporary failure and retries; after the rule is deleted the retry lands in the test project | A permanent bounce: Cloudflare turned a thrown error into a 5xx. Stop: every fault of ours would lose mail (ADR-0138, "Known unknowns") |
| **G3** | `bun scripts/inbound-mail-smoke.ts signed --run`; and through real SMTP the largest mail your provider sends (Google Workspace: one attachment of about 18 MB) | All PASS: 401s, a small mail and 24 MiB held (202), over 26 MiB a 413 bounce, over the edge ceiling Envoy's own 413, a truncated body never accepted. The real mail arrives | A FAIL names the check and the HTTP answer; `[inbound-mail] delivery outcome=…` in the frontend's log says why the BFF refused |
| **G3**, the refusal | Optional: a mail over 26 MiB from a provider that sends one (Microsoft 365 with a raised limit) | Refused by Cloudflare at SMTP time ("message too large") | If no provider is at hand, record "not run: Cloudflare's documented 25 MiB cap, and `signed` covered the BFF" |
| **G5** | Right after G3's large mail: dashboard → Workers & Pages → `inbound-mail-prod` → Metrics, the time of that mail | CPU time for that invocation well under the plan's limit, no `exceededCpu`, no memory error | **Stops the launch**: no fallback drops the digest (ADR-0138) |
| **G6** | `bun scripts/inbound-mail-smoke.ts malware --run`, then open the test project's E-Mail-Eingang | Both probes held (`[smoke] EICAR`, `[smoke] limit-exceeding archive`); the EICAR part „infected“, the archive's „failed“, never clean; neither can be filed; the EICAR mail's original download refused. On the dev stack: freshclam stopped for 49 h (or an old database) gives `failed` (`stale-signatures`) | A `clean` verdict on either: **stop**; read ADR-0157's known gap (a zip member over `MaxFileSize` scans clean) before judging |
| **G9** | Any time, offline: the pilot office (D4) exports a few hundred messages of project mail as `.eml` files or an `.mbox` (Outlook: drag to a folder; or Thunderbird's export), then `bun scripts/inbound-mail-smoke.ts dkim-share <dir-or-mbox>` | A number, not a pass: the aligned DKIM share is the share of their correspondents whose mail will read „Domain bestätigt“ and can be followed | Record it; tell the pilot office what it means before O7 |

Afterwards: dismiss every `[smoke]` mail in the test project, and check that
`cloudflare` passes again (no G2 rule left).

## 10. Operating it

**Pause** (the incident lever after that): `inboundMailPaused: "true"` in the stack file,
promote. The Worker answers every project mail address with a temporary failure as
soon as Cloudflare has the binding; the BFF answers 503. Senders see nothing at
first, then their server's "delayed" notice after some hours, and a bounce only
when their server gives up (typically after two to five days). Keep a pause
shorter than that. Nothing is lost while paused.

**One office off**: remove its organization from `inbound-mail` in WorkOS.
Within 30 s its addresses bounce as unknown; what is held stays held.

**Turning it off** (the managed off): `inboundMailEnabled: "false"`, promote.
The rule is updated to disabled, so Cloudflare refuses every address at SMTP
time ("Address does not exist"; never Drop, which would accept and discard), the
Worker is deleted after, the frontend loses `INBOUND_MAIL_DOMAIN` and shows
„Diese Installation empfängt keine E-Mails.“ Held mail stays. `postmaster@`
and `abuse@` keep forwarding, and the DMARC record stays: the domain still has
its MX at Cloudflare.

**Full removal**, in this order, each step applied before the next:
1. `inboundMailEnabled: "false"`, promote (above).
2. Comment out `inboundMailDomain`, `inboundMailZoneId`, `inboundMailOperatorAddress`,
   `inboundMailDmarc`, `inboundMailPaused` and `inboundMailEnabled` (`loadConfig`
   refuses `inboundMailDmarc` without the domain); remove the key from ESC
   (`esc env rm "matthiasbigl/$ENV" "pulumiConfig.$P:inboundMailSigningKeys"`); promote. Pulumi
   deletes the project rule, the two forwards and the DMARC record. Kept
   (`retainOnDelete`): Email Routing on the subdomain, and the operator's
   destination address, which is the account's and may serve other zones.
   On path (b), if the domain cutover has not given `archos.tech` a `dnsDmarc`
   yet, the zone is then without DMARC: set it there first if it should stay.
3. Dashboard: remove the subdomain under Email Routing → Settings (its MX and
   TXT go with it); `PATCH …/email/routing` with `{"support_subaddress":false}`
   (the call of §7) if nothing else in the zone uses it; delete the destination
   address if no other rule forwards to it.
4. Remove the token's added scopes; downgrade Workers Paid if nothing else needs it.
5. Data stays until its retention sweeps erase it. Reversing migration 0196
   needs every staged object and kept original erased first
   (below).

The scanner may stay on; it costs a pod and serves nothing else today.

**Rotate the signing key** (a leak, or yearly): add the successor to the same
ESC value (`{"<old>":"…","mi-<new month>":"<openssl rand -base64 32>"}`, two
entries at most), set `inboundMailSigningKeyId: <new>` in the stack file,
promote; then remove the old entry and promote again. The BFF accepts both in
between. Never edit the Worker's binding in the dashboard.

**Rotate a project's address** (it leaked, or spam): a manager, Einstellungen ›
Dokumente → „Neue Adresse erzeugen …“ (or the operation
`inbound-mail-address-rotate`). The old address bounces at once, every follow on
the project ends, held mail stays. „Ausschalten …“ switches the address off
without a successor.

**"My mail didn't arrive"**, in this order:
1. **Did the sender get a bounce?** Ask for its text.
   - "This message could not be delivered: the address is unknown or no longer
     valid. Help: {site}/e-mail-eingang/ Privacy: {site}/datenschutz/", where
     `{site}` is the website, `LANDING_URL` (`https://<webDomain>`; without one
     the text ends after "valid."): the
     address is mistyped, rotated, switched off, its project deleted, or the
     office lacks `inbound-mail`. Compare with the address the project shows
     now. The help page's "abgewiesen" section says the same to the sender.
   - "Address does not exist": no rule matched (the feature is off, or a typo
     before the `+` or in the domain).
   - "Unknown address: this message was not delivered.": not project-shaped
     (the 12-character token is cut or changed).
   - "Message too large" or similar: over 25 MiB as sent.
   - A rejection naming SPF, DKIM or DMARC: Cloudflare refused it (B3).
   - No bounce and only a delay notice: we are paused or failing; their server retries.
2. **Cloudflare → Email Routing → Activity log**, filtered by the recipient and
   time: Handled (reached the Worker), Rejected (authentication), Error (the
   Worker threw: a retry), nothing at all (it never reached Cloudflare: the
   sender's side).
3. **PostHog** `inbound_mail_refused` / `inbound_mail_received` / `inbound_mail_dropped`
   for the office (`organization_id`) and time; the frontend's
   `[inbound-mail] delivery outcome=` line for the same minute.
4. **In the project**: it may be filed already (the sender's own signed mail is
   filed directly into an E-Mail-Verlauf, with a notice to them), waiting in the
   E-Mail-Eingang (an outsider's unconfirmed mail is a row like any other), or
   folded under „Automatisch“. Waiting mail from outside the office expires
   after 14 days; dismissed and expired parts can be restored for 7 days (an
   outsider's expired mail cannot, nor a dismissed part of an outsider's mail
   whose domain did not confirm it).
5. An auto-reply or a delivery report is dropped on purpose (`inbound_mail_dropped`).
