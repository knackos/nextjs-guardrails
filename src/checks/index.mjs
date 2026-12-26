import { build } from './build.mjs';
import { e2e } from './e2e.mjs';
import { format } from './format.mjs';
import { lint } from './lint.mjs';
import { secrets } from './secrets.mjs';
import { types } from './types.mjs';
import { unit } from './unit.mjs';

export const checks = [format, lint, secrets, types, unit, build, e2e];
