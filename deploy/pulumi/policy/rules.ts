import * as k8s from "@pulumi/kubernetes";
import { BlockList, isIP } from "node:net";
import { ResourceValidationPolicy, ReportViolation, validateResourceOfType } from "@pulumi/policy";
import { UPSTREAM_SOAK_EXEMPT } from "./exemptions";

type PodSpec = k8s.types.output.core.v1.PodSpec;
type Container = k8s.types.output.core.v1.Container;

interface WorkloadProps {
  metadata?: { name?: string };
  spec?: { template?: { spec?: PodSpec } };
}

function forEachWorkload(check: (workload: WorkloadProps, report: ReportViolation) => void) {
  return [
    validateResourceOfType(k8s.apps.v1.Deployment, (props, _args, report) =>
      check(props as unknown as WorkloadProps, report),
    ),
    validateResourceOfType(k8s.apps.v1.StatefulSet, (props, _args, report) =>
      check(props as unknown as WorkloadProps, report),
    ),
    validateResourceOfType(k8s.apps.v1.DaemonSet, (props, _args, report) =>
      check(props as unknown as WorkloadProps, report),
    ),
  ];
}

function containersOf(pod: PodSpec | undefined): Container[] {
  if (!pod) return [];
  return [...(pod.containers ?? []), ...(pod.initContainers ?? [])];
}

const CREATED_WITH_POD_MANAGEMENT_POLICY: Record<string, string> = { qdrant: "Parallel" };

function isImmutableRef(image: string): boolean {
  if (image.includes("@sha256:")) return true;
  const tag = image.split("/").pop()?.split(":")[1];
  return tag !== undefined && tag !== "latest";
}

const PORT_NAME_LIMIT = 15;

export function exceptIsStrictSubset(cidr: string, except: string): boolean {
  const [outer, outerPrefix] = cidr.split("/");
  const [inner, innerPrefix] = except.split("/");
  if (isIP(outer) === 0 || isIP(outer) !== isIP(inner)) return false;
  if (inner.toLowerCase().startsWith("::ffff:") || Number(innerPrefix) <= Number(outerPrefix)) return false;
  const family = isIP(outer) === 6 ? "ipv6" : "ipv4";
  const block = new BlockList();
  block.addSubnet(outer, Number(outerPrefix), family);
  return block.check(inner, family);
}

export const policies: ResourceValidationPolicy[] = [
  {
    name: "deployment-rollout-gated",
    description:
      "Deployments must gate their rollout with a stability soak (minReadySeconds), so a " +
      "crash-on-first-request image cannot walk through the fleet. progressDeadlineSeconds " +
      "is not required: apps/v1 defaults it to 600. See deploy/pulumi/src/platform/rollout.ts.",
    enforcementLevel: "mandatory",
    validateResource: validateResourceOfType(
      k8s.apps.v1.Deployment,
      (deployment, _args, report: ReportViolation) => {
        const spec = deployment.spec;
        if (!spec) return;
        const name = deployment.metadata?.name ?? "<unnamed>";
        if (UPSTREAM_SOAK_EXEMPT[name]) return;
        if (!spec.minReadySeconds || spec.minReadySeconds < 1) {
          report(
            `Deployment "${name}" does not set spec.minReadySeconds. Without it a new pod ` +
              `counts as available the instant it first passes readiness, so a broken ` +
              `image rolls through every replica before anything notices.`,
          );
        }
      },
    ),
  },

  {
    name: "deployment-no-capacity-dip",
    description:
      "A multi-replica Deployment must roll by SURGING (maxUnavailable: 0), not by " +
      "removing capacity first. `Recreate` is allowed only for declared singletons.",
    enforcementLevel: "mandatory",
    validateResource: validateResourceOfType(
      k8s.apps.v1.Deployment,
      (deployment, _args, report: ReportViolation) => {
        const spec = deployment.spec;
        if (!spec) return;
        const name = deployment.metadata?.name ?? "<unnamed>";
        const replicas = spec.replicas ?? 2;
        const type = spec.strategy?.type ?? "RollingUpdate";

        if (type === "Recreate") {
          if (replicas > 1) {
            report(
              `Deployment "${name}" uses the Recreate strategy with ${replicas} replicas, ` +
                `which takes the entire tier down on every deploy. Recreate is only for ` +
                `single-replica workloads that must never run twice concurrently.`,
            );
          }
          return;
        }

        const maxUnavailable = spec.strategy?.rollingUpdate?.maxUnavailable;
        if (replicas === 1 && maxUnavailable === undefined) return;
        if (maxUnavailable === undefined || String(maxUnavailable) !== "0") {
          report(
            `Deployment "${name}" rolls with maxUnavailable=${
              maxUnavailable === undefined ? "unset (defaults to 25%)" : String(maxUnavailable)
            }. Set spec.strategy.rollingUpdate.maxUnavailable: 0 so a replacement pod is ` +
              `proven healthy BEFORE any serving replica is taken away.`,
          );
        }
      },
    ),
  },

  {
    name: "statefulset-rollout-gated",
    description:
      "StatefulSets must roll one pod at a time with a stability soak. (StatefulSets " +
      "have no progressDeadlineSeconds; minReadySeconds is the gate.)",
    enforcementLevel: "mandatory",
    validateResource: validateResourceOfType(
      k8s.apps.v1.StatefulSet,
      (statefulSet, _args, report: ReportViolation) => {
        const spec = statefulSet.spec;
        if (!spec) return;
        const name = statefulSet.metadata?.name ?? "<unnamed>";
        const type = spec.updateStrategy?.type ?? "RollingUpdate";
        if (type !== "RollingUpdate") {
          report(
            `StatefulSet "${name}" uses updateStrategy "${type}". OnDelete means a ` +
              `\`pulumi up\` updates the template and rolls NOTHING — the deploy reports ` +
              `success while every pod keeps running the old image.`,
          );
        }
        if (!spec.minReadySeconds || spec.minReadySeconds < 1) {
          report(
            `StatefulSet "${name}" does not set spec.minReadySeconds, so the controller ` +
              `moves to the next ordinal as soon as a pod first reports Ready.`,
          );
        }
      },
    ),
  },

  {
    name: "statefulset-no-immutable-field-writes",
    description:
      "A StatefulSet must not declare `podManagementPolicy`. Kubernetes allows only " +
      "replicas / ordinals / template / updateStrategy / " +
      "persistentVolumeClaimRetentionPolicy / minReadySeconds to be updated in place, so " +
      "writing this field onto an existing StatefulSet makes Pulumi plan a REPLACE — for " +
      "seaweedfs that is a storage outage, and for clickhouse the trace store. `OrderedReady` " +
      "is already the default when the field is unset. The one exception is a StatefulSet " +
      "created with the field and never changed (`CREATED_WITH_POD_MANAGEMENT_POLICY`).",
    enforcementLevel: "mandatory",
    validateResource: validateResourceOfType(
      k8s.apps.v1.StatefulSet,
      (statefulSet, _args, report: ReportViolation) => {
        const policy = statefulSet.spec?.podManagementPolicy;
        if (policy === undefined) return;
        const name = statefulSet.metadata?.name ?? "";
        if (CREATED_WITH_POD_MANAGEMENT_POLICY[name] === policy) return;
        report(
          `StatefulSet "${statefulSet.metadata?.name ?? "<unnamed>"}" sets ` +
            `podManagementPolicy="${policy}", an immutable field: on an existing ` +
            `StatefulSet this plans a replace (delete + recreate), not an update. Drop it — ` +
            `unset already means OrderedReady.`,
        );
      },
    ),
  },

  {
    name: "workload-graceful-termination",
    description:
      "Every workload must state its shutdown budget. The Kubernetes default of 30s " +
      "SIGKILLs anything that drains real work on SIGTERM — for this stack that means " +
      "in-flight research jobs and streaming chat WebSockets, on every single deploy.",
    enforcementLevel: "mandatory",
    validateResource: forEachWorkload((workload, report) => {
      const pod = workload.spec?.template?.spec;
      const name = workload.metadata?.name ?? "<unnamed>";
        const grace = pod?.terminationGracePeriodSeconds;
        if (grace === undefined) {
          report(
            `Workload "${name}" does not set terminationGracePeriodSeconds, so it inherits ` +
              `the 30s default. Set it explicitly from a ROLLOUT profile ` +
              `(deploy/pulumi/src/platform/rollout.ts) — even 30s is fine, as long as it is ` +
              `a decision rather than an accident.`,
          );
        } else if (grace < 5) {
          report(
          `Workload "${name}" sets terminationGracePeriodSeconds=${grace}, which is too ` +
            `short for the container to finish anything in flight.`,
        );
      }
    }),
  },

  {
    name: "container-resources-bounded",
    description:
      "Every container needs CPU + memory requests AND limits. The provider lists this " +
      "as a cluster-autoscaler prerequisite (docs/deployment/kubernetes.md §1), and an " +
      "unbounded pod is what turns one bad rollout into node-wide eviction.",
    enforcementLevel: "mandatory",
    validateResource: forEachWorkload((workload, report) => {
      const name = workload.metadata?.name ?? "<unnamed>";
      for (const container of containersOf(workload.spec?.template?.spec)) {
        const missing = [
            container.resources?.requests?.cpu ? undefined : "requests.cpu",
            container.resources?.requests?.memory ? undefined : "requests.memory",
            container.resources?.limits?.cpu ? undefined : "limits.cpu",
            container.resources?.limits?.memory ? undefined : "limits.memory",
          ].filter((m): m is string => m !== undefined);
        if (missing.length > 0) {
          report(`Container "${container.name}" in "${name}" is missing ${missing.join(", ")}.`);
        }
      }
    }),
  },

  {
    name: "moving-tag-must-repull",
    description:
      "A container on a MOVING tag (`latest`, or no tag) must set imagePullPolicy: Always. " +
      "Otherwise a rescheduled pod silently keeps whatever layer that node had cached, and " +
      "a deploy 'succeeds' without shipping the new code.",
    enforcementLevel: "mandatory",
    validateResource: forEachWorkload((workload, report) => {
      const name = workload.metadata?.name ?? "<unnamed>";
      for (const container of containersOf(workload.spec?.template?.spec)) {
        if (!container.image || isImmutableRef(container.image)) continue;
        if (container.imagePullPolicy !== "Always") {
          report(
            `Container "${container.name}" in "${name}" uses the moving reference ` +
              `"${container.image}" with imagePullPolicy=` +
              `${container.imagePullPolicy ?? "unset"}. Use pullPolicyFor() from ` +
              `src/config/images.ts, or pin the tag.`,
          );
        }
      }
    }),
  },

  {
    name: "prefer-immutable-image-tags",
    description:
      "Pin every image to a digest or a version tag, never `latest`. A moving tag means the " +
      "running version changes at unpredictable times — every node replacement the " +
      "provider performs is an unreviewed upgrade.",
    enforcementLevel: "mandatory",
    validateResource: forEachWorkload((workload, report) => {
      const name = workload.metadata?.name ?? "<unnamed>";
      for (const container of containersOf(workload.spec?.template?.spec)) {
        if (container.image && !isImmutableRef(container.image)) {
          report(
            `Container "${container.name}" in "${name}" tracks "${container.image}". ` +
              `Pin it to a digest or a released version.`,
          );
        }
      }
    }),
  },

  {
    name: "workload-health-probes",
    description:
      "Advisory: a container with no probe at all is invisible to the rollout gate — " +
      "Kubernetes calls it Ready as soon as the process starts, so minReadySeconds " +
      "measures nothing. A poll-loop worker with no port touches a liveness file its probe " +
      "reads (purger, folder-cards-worker); a sidecar probes what it produces (freshclam's log).",
    enforcementLevel: "advisory",
    validateResource: forEachWorkload((workload, report) => {
      const name = workload.metadata?.name ?? "<unnamed>";
      for (const container of workload.spec?.template?.spec?.containers ?? []) {
        if (!container.readinessProbe && !container.livenessProbe) {
          report(
            `Container "${container.name}" in "${name}" declares neither a readiness nor ` +
              `a liveness probe.`,
          );
        }
      }
    }),
  },

  {
    name: "network-policy-except-in-cidr",
    description:
      "Every ipBlock.except must be a strict subset of its cidr. Preview accepts any value and the API " +
      "server refuses the object, which stops the deploy halfway.",
    enforcementLevel: "mandatory",
    validateResource: validateResourceOfType(
      k8s.networking.v1.NetworkPolicy,
      (policy, _args, report: ReportViolation) => {
        const peers = [
          ...(policy.spec?.egress ?? []).flatMap((rule) => rule.to ?? []),
          ...(policy.spec?.ingress ?? []).flatMap((rule) => rule.from ?? []),
        ];
        for (const { ipBlock } of peers) {
          if (!ipBlock) continue;
          for (const except of ipBlock.except ?? []) {
            if (exceptIsStrictSubset(ipBlock.cidr, except)) continue;
            report(
              `NetworkPolicy "${policy.metadata?.name ?? "<unnamed>"}" excepts ${except} from ${ipBlock.cidr}, which does ` +
                `not contain it. The API server reads an IPv4-mapped range (::ffff:…) as IPv4: put it in the IPv4 ipBlock.`,
            );
          }
        }
      },
    ),
  },

  {
    name: "port-name-length",
    description: "Kubernetes refuses a container port name over 15 characters; nothing before the API server checks it.",
    enforcementLevel: "mandatory",
    validateResource: forEachWorkload((workload, report) => {
      for (const container of containersOf(workload.spec?.template?.spec)) {
        for (const { name } of container.ports ?? []) {
          if (name && name.length > PORT_NAME_LIMIT) {
            report(`Container "${container.name}" in "${workload.metadata?.name}" names a port "${name}": ${name.length} characters, at most ${PORT_NAME_LIMIT} are allowed.`);
          }
        }
      }
    }),
  },

  {
    name: "no-edge-request-buffer",
    description:
      "BackendTrafficPolicy.requestBuffer holds each body in Envoy's memory, so a few concurrent uploads " +
      "take the edge down for every route.",
    enforcementLevel: "mandatory",
    validateResource: (args, report) => {
      if (!args.type.endsWith(":BackendTrafficPolicy") || args.props.spec?.requestBuffer === undefined) return;
      report(
        `BackendTrafficPolicy "${args.props.metadata?.name ?? args.name}" sets requestBuffer. Bound the body by a ` +
          `Content-Length header match and a direct 413, as SIGNED_INTERNAL_ROUTE does (src/app/httproutes.ts).`,
      );
    },
  },
];
