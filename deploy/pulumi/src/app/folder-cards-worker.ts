import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from '../config'
import { appPullPolicy, backendImage } from '../config/images'
import { toResourceRequirements } from '../config/resources'
import { commonLabels } from "../platform/namespaces";
import { installPdb, onNodeGroup, spreadAcrossNodes } from "../platform/scheduling";
import { hardenedContainerSecurityContext } from "../platform/security";
import { agentWorkerRollout, gracefulShutdown, secretChecksumAnnotations, surgeRollout } from "../platform/rollout";
import { AppSecrets, AppWiring, folderCardsWorkerEnv } from "./config";
import { hatchetBacklog, installQueueScaledObject } from "./keda-scaling";
import { UID } from "../constants";

export const TIER = "folder-cards-worker";
export const WORKFLOW = "folder-cards-build";
export const LIVENESS_FILE = "/tmp/folder-cards-worker.alive";

export function installFolderCardsWorker(
  w: AppWiring,
  cfg: DeployConfig,
  secrets: AppSecrets,
  dependsOn: pulumi.Resource[],
): {
  deployment: k8s.apps.v1.Deployment;
  scaledObject: k8s.apiextensions.CustomResource;
  pdb: k8s.policy.v1.PodDisruptionBudget;
} {
  const labels = commonLabels(TIER);
  const tier = cfg.folderCardsWorker;
  const profile = agentWorkerRollout(tier.drainSeconds);
  const shutdown = gracefulShutdown(profile);

  const deployment = new k8s.apps.v1.Deployment(
    TIER,
    {
      metadata: { name: TIER, namespace: w.namespace, labels },
      spec: {
        replicas: tier.minReplicas,
        selector: { matchLabels: labels },
        ...surgeRollout(profile),
        template: {
          metadata: { labels, annotations: secretChecksumAnnotations(secrets.checksum) },
          spec: {
            enableServiceLinks: false,
            imagePullSecrets: w.imagePullSecrets,
            securityContext: { runAsNonRoot: true, runAsUser: UID.backend, runAsGroup: UID.backend },
            terminationGracePeriodSeconds: shutdown.terminationGracePeriodSeconds,
            topologySpreadConstraints: spreadAcrossNodes(labels),
            ...onNodeGroup(cfg.nodeGroups.app),
            containers: [
              {
                name: TIER,
                image: backendImage(cfg),
                imagePullPolicy: appPullPolicy(cfg, backendImage(cfg)),
                securityContext: hardenedContainerSecurityContext(),
                env: folderCardsWorkerEnv(w, LIVENESS_FILE),
                resources: toResourceRequirements(tier.resources),
                livenessProbe: {
                  exec: {
                    command: [
                      "python",
                      "-c",
                      `import os,sys,time; f='${LIVENESS_FILE}'; ` +
                        "sys.exit(0 if os.path.exists(f) and time.time()-os.path.getmtime(f) < 120 else 1)",
                    ],
                  },
                  initialDelaySeconds: 30,
                  periodSeconds: 30,
                  failureThreshold: 3,
                },
                startupProbe: {
                  exec: {
                    command: ["python", "-c", `import os,sys; sys.exit(0 if os.path.exists('${LIVENESS_FILE}') else 1)`],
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
    name: TIER,
    deployment,
    labels,
    minReplicas: tier.minReplicas,
    maxReplicas: tier.maxReplicas,
    concurrency: tier.concurrency,
    backlog: hatchetBacklog(WORKFLOW),
    dependsOn,
  });

  const pdb = installPdb(TIER, w.namespace, w.provider, labels, [deployment]);
  return { deployment, scaledObject, pdb };
}
