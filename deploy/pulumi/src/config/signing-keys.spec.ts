import { describe, expect, it } from "vitest";
import * as pulumi from "@pulumi/pulumi";
import { bffSigningConfig } from "./signing-keys";

const KEY = Buffer.alloc(32, 1).toString("base64");

const config = (values: Record<string, string>) =>
  ({
    get: (name: string) => values[name],
    getSecret: (name: string) => (values[name] === undefined ? undefined : pulumi.secret(values[name])),
  }) as unknown as pulumi.Config;

const resolve = (value: pulumi.Output<string>) => new Promise<string>((done) => value.apply(done));

describe("the BFF's own signing key", () => {
  it("is optional while the shared token still signs", async () => {
    const signing = bffSigningConfig(config({}));
    expect(signing.stage).toBe("accept");
    expect(await resolve(signing.signingKey)).toBe("");
    expect(await resolve(signing.acceptedSigningKey)).toBe("");
  });

  it.each(["issue", "only"])("is required at stage %s", async (internalAuthStage) => {
    expect(() => bffSigningConfig(config({ internalAuthStage }))).toThrow(/bffSigningKey/);
    const signing = bffSigningConfig(config({ internalAuthStage, bffSigningKey: KEY }));
    expect(signing.stage).toBe(internalAuthStage);
    expect(await resolve(signing.signingKey)).toBe(KEY);
    expect(await pulumi.isSecret(signing.signingKey)).toBe(true);
  });

  it("refuses a stage it does not know", () => {
    expect(() => bffSigningConfig(config({ internalAuthStage: "later", bffSigningKey: KEY }))).toThrow(/accept, issue, only/);
  });
});
