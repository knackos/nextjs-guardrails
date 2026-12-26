import { format } from './format.mjs';
import { lint } from './lint.mjs';
import { secrets } from './secrets.mjs';

export const checks = [format, lint, secrets];
