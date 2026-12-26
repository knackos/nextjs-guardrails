import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import { shared } from './shared.mjs';

export default function guardrails(appDir) {
  return [{ ignores: ['.next/**', 'out/**', 'next-env.d.ts'] }, ...nextVitals, ...nextTypescript, ...shared(appDir)];
}
