import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import type { DeployConfig } from "../config";
import { appPullPolicy, backendImage } from "../config/images";
import { toResourceRequirements, type QueueWorkerTier } from "../config/resources";
import { commonLabels } from "../platform/namespaces";
import { installPdb, onNodeGroup, spreadAcrossNodes } from "../platform/scheduling";
import { hardenedContainerSecurityContext } from "../platform/security";
import { agentWorkerRollout, gracefulShutdown, secretChecksumAnnotations, surgeRollout } from "../platform/rollout";
import { AppSecrets, AppWiring } from "./config";
import { hatchetBacklog, installQueueScaledObject } from "./keda-scaling";
import { UID } from "../constants";

export interface QueueWorker {
  name: string;
  workflow: string;
  tier: QueueWorkerTier;
  replicas: number;
  env: k8s.types.input.core.v1.EnvVar[];
  checksum: pulumi.Input<string>;
  livenessFile: string;
  staleAfterSeconds: number;
  adoptHpa?: string;
}

export function installQueueWorker(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  dependsOn: pulumi.Resource[],
  worker: QueueWorker,
): {
  deployment: k8s.apps.v1.Deployment;
  scaledObject: k8s.apiextensions.CustomResource;
  pdb: k8s.policy.v1.PodDisruptionBudget;
} {
  const { name, tier, livenessFile } = worker;
  const labels = commonLabels(name);
  const profile = agentWorkerRollout(tier.drainSeconds);
  const shutdown = gracefulShutdown(profile);

  const deployment = new k8s.apps.v1.Deployment(
    name,
    {
      metadata: { name, namespace: w.namespace, labels },
      spec: {
        replicas: worker.replicas,
        selector: { matchLabels: labels },
        ...surgeRollout(profile),
        template: {
          metadata: { labels, annotations: secretChecksumAnnotations(worker.checksum) },
          spec: {
            enableServiceLinks: false, // see platform/security.ts — service-link env collisions
            imagePullSecrets: w.imagePullSecrets,
            securityContext: { runAsNonRoot: true, runAsUser: UID.backend, runAsGroup: UID.backend },
            terminationGracePeriodSeconds: shutdown.terminationGracePeriodSeconds,
            topologySpreadConstraints: spreadAcrossNodes(labels),
            ...onNodeGroup(cfg.nodeGroups.app),
            containers: [
              {
                name,
                image: backendImage(cfg),
                imagePullPolicy: appPullPolicy(cfg, backendImage(cfg)),
                securityContext: hardenedContainerSecurityContext(),
                env: worker.env,
                resources: toResourceRequirements(tier.resources),
                livenessProbe: {
                  exec: {
                    command: [
                      "python",
                      "-c",
                      `import os,sys,time; f='${livenessFile}'; ` +
                        `sys.exit(0 if os.path.exists(f) and time.time()-os.path.getmtime(f) < ${worker.staleAfterSeconds} else 1)`,
                    ],
                  },
                  initialDelaySeconds: 30,
                  periodSeconds: 30,
                  failureThreshold: 3,
                },
                startupProbe: {
                  exec: {
                    command: ["python", "-c", `import os,sys; sys.exit(0 if os.path.exists('${livenessFile}') else 1)`],
                  },
                  periodSeconds: 10,
                  failureThreshold: 60,
                },
              },
            ],
          },
        },
      },
    },
    {
      provider: w.provider,
      dependsOn: [secrets.secret, ...dependsOn],
      ignoreChanges: ["spec.replicas"],
      customTimeouts: {
        create: `${Math.ceil(profile.progressDeadlineSeconds / 60) + 15}m`,
        update: `${Math.ceil(profile.progressDeadlineSeconds / 60) + 15}m`,
      },
    },
  );

  const scaledObject = installQueueScaledObject(w, {
    name,
    deployment,
    labels,
    minReplicas: tier.minReplicas,
    maxReplicas: tier.maxReplicas,
    concurrency: tier.concurrency,
    backlog: hatchetBacklog(worker.workflow),
    adoptHpa: worker.adoptHpa,
    dependsOn,
  });

  const pdb = installPdb(name, w.namespace, w.provider, labels, [deployment]);

  return { deployment, scaledObject, pdb };
}
