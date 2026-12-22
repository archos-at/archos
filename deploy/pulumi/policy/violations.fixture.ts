import type { ResourceValidationArgs } from "@pulumi/policy";
import { policies } from "./rules";

export interface Planned {
  type: string;
  name: string;
  inputs: Record<string, any>;
}

export function violations({ type, name, inputs }: Planned): string[] {
  const found: string[] = [];
  const args = {
    type,
    name,
    urn: name,
    props: inputs,
    notApplicable: () => undefined,
    isType: (cls: unknown) => (cls as { __pulumiType?: string }).__pulumiType === type,
  } as unknown as ResourceValidationArgs;
  for (const policy of policies.filter((p) => p.enforcementLevel === "mandatory")) {
    for (const validate of [policy.validateResource ?? []].flat()) validate(args, (message) => found.push(`${policy.name}: ${message}`));
  }
  return found;
}
