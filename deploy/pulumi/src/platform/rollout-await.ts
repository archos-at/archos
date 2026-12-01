import * as pulumi from "@pulumi/pulumi";

export const ROLLED_WORKLOADS = new Set([
  "kubernetes:apps/v1:Deployment",
  "kubernetes:apps/v1:StatefulSet",
  "kubernetes:apps/v1:DaemonSet",
]);

type Container = { image?: unknown };
type Workload = {
  metadata?: pulumi.Input<{ annotations?: Record<string, string> }>;
  spec?: { template?: { spec?: { containers?: Container[]; initContainers?: Container[] } } };
};

export function runsAppImage(props: Workload, registry: string): boolean {
  const pod = props.spec?.template?.spec;
  return [...(pod?.containers ?? []), ...(pod?.initContainers ?? [])].some(
    (c) => typeof c.image === "string" && c.image.startsWith(`${registry}/`),
  );
}

/**
 * `rolloutAwait: after`: every workload that runs one of this deploy's images
 * rolls without Pulumi waiting on it; scripts/await-rollouts.sh waits for all
 * of them at once after `pulumi up`. Jobs keep their await.
 */
export function skipRolloutAwait(registry: string): void {
  pulumi.runtime.registerResourceTransform((args) => {
    if (!ROLLED_WORKLOADS.has(args.type)) return undefined;
    const props = args.props as Workload;
    if (!runsAppImage(props, registry)) return undefined;
    const metadata = pulumi.output(props.metadata ?? {}).apply((m) => ({
      ...m,
      annotations: { ...(m.annotations ?? {}), "pulumi.com/skipAwait": "true" },
    }));
    return { props: { ...args.props, metadata }, opts: args.opts };
  });
}
