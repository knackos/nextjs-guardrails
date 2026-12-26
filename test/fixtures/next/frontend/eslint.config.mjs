import guardrails from "../nextjs-guardrails/configs/eslint/next.mjs";

const config = guardrails(import.meta.dirname);

export default config;
