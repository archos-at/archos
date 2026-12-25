#!/usr/bin/env node
// Usage: explain-failure.mjs <pulumi log>   (run-explained.sh calls it when pulumi fails)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const URN = String.raw`(urn:pulumi:[^\s"']+)`;

const CAUSES = [
  {
    match: new RegExp(String.raw`unable to replace resource "${URN}" as part of replacing "${URN}" as it is currently marked for protection`),
    explain: ([, held, changed]) =>
      `${nameOf(held)} holds data and would be replaced because ${nameOf(changed)} changes. Nothing was applied.\n` +
      `Refer to ${nameOf(changed)} by a constant name in the program, not by its output, and the workload only rolls.\n` +
      `The state still records the old reference, so ship that change alone first and the new value in the next deploy.`,
  },
  {
    match: /is already managed by the hpa '([^']+)'/,
    explain: ([, hpa]) =>
      `A plain HPA still scales this workload. Pass adoptHpa: "${hpa}" to installQueueScaledObject (src/app/keda-scaling.ts).\n` +
      `If the next deploy then hangs on deleting the HPA, drop its record: ` +
      `pulumi state delete --yes '<urn of HorizontalPodAutoscaler ${hpa}>' (pulumi stack --show-urns), and rerun.`,
  },
  {
    match: /conflicts? with "(kubectl[^"]*)"/,
    explain: ([, manager]) =>
      `Someone changed this object by hand, so "${manager}" owns the field. Remove that entry from metadata.managedFields:\n` +
      `kubectl get <resource> --show-managed-fields -o json, then\n` +
      `kubectl patch <resource> --type=json -p '[{"op":"test","path":"/metadata/managedFields/<i>/manager","value":"${manager}"},` +
      `{"op":"remove","path":"/metadata/managedFields/<i>"}]'\nIt changes no spec value. Then rerun.`,
  },
  {
    match: /zones\/\w+[\s\S]{0,400}?(?:Unauthorized to access requested resource|"code":\s*(?:9109|10000))/,
    explain: () =>
      `This stack's Cloudflare token does not reach the zone; each stack reads its own from ESC.\n` +
      `Check it with scripts/check-cloudflare-token.sh --stack <dev|prod>, and set cloudflareApiToken in that ESC environment.`,
  },
  {
    match: /"hatchet" has no deployed releases/,
    explain: () =>
      `An earlier Hatchet install failed and left its release record. Delete only the record:\n` +
      `kubectl -n background-work delete secret -l owner=helm,name=hatchet\n` +
      `then pulumi refresh --yes --target '<urn of Release hatchet>' and rerun; the install adopts the running objects.`,
  },
  {
    match: new RegExp(String.raw`(?:update|updating)[^\n]*"${URN}"[^\n]*not found`),
    explain: ([, urn]) =>
      `${nameOf(urn)} was deleted in the cluster while the Pulumi state still holds it. Drop the entry and rerun:\n` +
      `pulumi refresh --yes --target '${urn}'`,
  },
  {
    match: /Destination address is not verified/,
    explain: () =>
      `Cloudflare mailed a verification link to inboundMailOperatorAddress. Click it, then rerun this job.\n` +
      `A stack that shares an address already verified sets inboundMailOperatorAddressShared: "true".`,
  },
  {
    match: /object is being deleted: (\S+) "([^"]+)" already exists/,
    explain: ([, kind, name]) =>
      `The old ${kind} "${name}" is still being deleted. Rerun this job once it is gone: kubectl get ${kind} -A | grep ${name}`,
  },
  {
    match: /Policy Violations:?|\[mandatory\]/i,
    explain: () =>
      `A mandatory rule of policy/rules.ts refused the plan; the lines marked [mandatory] above name the rule and the resource.\n` +
      `A Deployment that comes with a release manifest fetched by URL goes in UPSTREAM_SOAK_EXEMPT (policy/exemptions.ts) with its reason.`,
  },
];

function nameOf(urn) {
  const [type, name] = urn.split("::").slice(-2);
  return `${type.split(":").pop()} ${name}`;
}

export function explain(log) {
  return CAUSES.flatMap(({ match, explain: say }) => {
    const hit = log.match(match);
    return hit ? [say(hit)] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const cause of explain(readFileSync(process.argv[2], "utf8"))) {
    console.log(`::error title=What to do::${cause.replaceAll("%", "%25").replaceAll("\n", "%0A")}`);
  }
}
