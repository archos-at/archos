import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { quantityBytes } from "../config/quantity";

export function growPvcToConfigured(
  name: string,
  args: {
    provider: k8s.Provider;
    namespace: pulumi.Input<string>;
    pvcName: string;
    configured: string;
    dependsOn: pulumi.Resource[];
  },
): k8s.core.v1.PersistentVolumeClaimPatch {
  const live = k8s.core.v1.PersistentVolumeClaim.get(
    `${name}-live`,
    pulumi.interpolate`${args.namespace}/${args.pvcName}`,
    { provider: args.provider, dependsOn: args.dependsOn },
  );
  const size = live.spec.apply((spec) =>
    largerQuantity(spec?.resources?.requests?.storage ?? args.configured, args.configured),
  );
  return new k8s.core.v1.PersistentVolumeClaimPatch(
    name,
    {
      metadata: {
        name: args.pvcName,
        namespace: args.namespace,
        annotations: { "pulumi.com/patchForce": "true" },
      },
      spec: { resources: { requests: { storage: size } } },
    },
    { provider: args.provider, dependsOn: [live] },
  );
}

export function largerQuantity(live: string, configured: string): string {
  return quantityBytes(configured) > quantityBytes(live) ? configured : live;
}
