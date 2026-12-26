import { readFileSync } from 'node:fs';
export { scanLuau, tokenize } from './luau.js';
export { scanPlace } from './place.js';
export { lookup, namesOf, STATUS } from './lookup.js';
export const features = JSON.parse(readFileSync(new URL('../dist/features.json', import.meta.url), 'utf8'));
