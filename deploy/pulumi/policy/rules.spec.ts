import { describe, expect, it } from "vitest";
import { exceptIsStrictSubset } from "./rules";
import { violations } from "./violations.fixture";

const rulesBroken = (type: string, inputs: Record<string, any>) => [
  ...new Set(violations({ type: `kubernetes:${type}`, name: "x", inputs: { metadata: { name: "x" }, ...inputs } }).map((v) => v.split(":")[0])),
];

const container = {
  name: "app",
  image: "app:1.2.3",
  resources: { requests: { cpu: "1", memory: "1Gi" }, limits: { cpu: "1", memory: "1Gi" } },
};
const deployment = (pod: Record<string, any> = {}, spec: Record<string, any> = {}) => ({
  spec: {
    replicas: 2,
    minReadySeconds: 10,
    strategy: { rollingUpdate: { maxUnavailable: 0 } },
    template: { spec: { terminationGracePeriodSeconds: 30, containers: [container], ...pod } },
    ...spec,
  },
});

describe("the policy pack's mandatory rules", () => {
  it("accepts a workload that sets what they ask for", () => {
    expect(rulesBroken("apps/v1:Deployment", deployment())).toEqual([]);
  });

  it.each<[string, string, Record<string, any>]>([
    ["deployment-rollout-gated", "apps/v1:Deployment", deployment({}, { minReadySeconds: undefined })],
    ["deployment-no-capacity-dip", "apps/v1:Deployment", deployment({}, { strategy: { type: "Recreate" } })],
    ["deployment-no-capacity-dip", "apps/v1:Deployment", deployment({}, { strategy: undefined })],
    ["workload-graceful-termination", "apps/v1:Deployment", deployment({ terminationGracePeriodSeconds: undefined })],
    ["container-resources-bounded", "apps/v1:Deployment", deployment({ containers: [{ ...container, resources: {} }] })],
    ["port-name-length", "apps/v1:Deployment", deployment({ containers: [{ ...container, ports: [{ containerPort: 1, name: "hatchet-controllers" }] }] })],
    ["statefulset-rollout-gated", "apps/v1:StatefulSet", deployment({}, { updateStrategy: { type: "OnDelete" } })],
    ["statefulset-no-immutable-field-writes", "apps/v1:StatefulSet", deployment({}, { podManagementPolicy: "Parallel" })],
    ["no-edge-request-buffer", "gateway.envoyproxy.io/v1alpha1:BackendTrafficPolicy", { spec: { requestBuffer: { limit: "27Mi" } } }],
    [
      "network-policy-except-in-cidr",
      "networking.k8s.io/v1:NetworkPolicy",
      { spec: { egress: [{ to: [{ ipBlock: { cidr: "::/0", except: ["fc00::/7", "::ffff:0:0/96"] } }] }] } },
    ],
  ])("%s refuses its case", (rule, type, inputs) => {
    expect(rulesBroken(type, inputs)).toEqual([rule]);
  });

  it("refuses a moving tag, and one that would not be pulled again", () => {
    expect(rulesBroken("apps/v1:Deployment", deployment({ containers: [{ ...container, image: "app:latest" }] }))).toEqual([
      "moving-tag-must-repull",
      "prefer-immutable-image-tags",
    ]);
  });

  it.each([
    ["0.0.0.0/0", "10.0.0.0/8", true],
    ["::/0", "fc00::/7", true],
    ["10.0.0.0/8", "10.0.0.0/8", false],
    ["10.0.0.0/8", "192.168.0.0/16", false],
    ["0.0.0.0/0", "fc00::/7", false],
    ["::/0", "::ffff:0:0/96", false],
  ])("%s minus %s: %s", (cidr, except, strict) => {
    expect(exceptIsStrictSubset(cidr, except)).toBe(strict);
  });
});
