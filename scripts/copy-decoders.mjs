// Copies the Draco and Basis (KTX2) decoders from three.js into public/vendor.
// They are only fetched at runtime when a model actually needs them.
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const libs = join(root, 'node_modules/three/examples/jsm/libs');
const out = join(root, 'public/vendor');
mkdirSync(out, { recursive: true });
cpSync(join(libs, 'draco/gltf'), join(out, 'draco'), { recursive: true });
cpSync(join(libs, 'basis'), join(out, 'basis'), { recursive: true });
console.log('decoders copied to public/vendor');
