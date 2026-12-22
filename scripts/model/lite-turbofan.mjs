// The light turbofan is not a simplified copy: it is generated from the same definition as the full model, with fewer steps and with the
// colours written into the file (scripts/model/turbofan/materials.mjs `lite`), so the outline and the look agree when the full model takes over.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineCuts, engineDocument } from './turbofan/document.mjs';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'turbofan');
/** What the light file depends on, for the up-to-date check of scripts/make-lite.mjs. */
export const key = () => readdirSync(dir).sort().map((f) => readFileSync(join(dir, f), 'utf8')).join('');
export const source = () => engineDocument('lite');
/** Data the light tier's code needs beside the model: the coloured faces of the cutaway. */
export const data = () => ({ 'src/look/engine-cuts.json': engineCuts() });
