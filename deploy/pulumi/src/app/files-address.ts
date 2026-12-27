import * as k8s from "@pulumi/kubernetes";

type EnvVar = k8s.types.input.core.v1.EnvVar;

export const FILES_ADDRESS = { name: "files", port: 8700 } as const;

export function filesUrl(): string {
  return `http://${FILES_ADDRESS.name}:${FILES_ADDRESS.port}`;
}

export function filesUrlEnv(): EnvVar[] {
  return [{ name: "FILES_URL", value: filesUrl() }];
}
