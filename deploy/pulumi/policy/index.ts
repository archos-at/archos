import { PolicyPack } from "@pulumi/policy";
import { policies } from "./rules";

export default new PolicyPack("grid-oib-guardrails", { policies });
