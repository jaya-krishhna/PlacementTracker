// "Build" step for the backend: generates the OpenAPI document from the Zod
// schemas and writes openapi.json. Fails (exit 1) if generation breaks.
// Needs no .env and no database.
import { writeFileSync } from 'node:fs';
import { buildOpenApiDocument } from '../src/config/swagger.js';

const doc = buildOpenApiDocument();
const paths = Object.keys(doc.paths ?? {});
if (paths.length === 0) {
  console.error('OpenAPI build failed: no paths registered');
  process.exit(1);
}
writeFileSync(new URL('../openapi.json', import.meta.url), JSON.stringify(doc, null, 2));
console.log(`openapi.json written: ${paths.length} paths`);
for (const p of paths) console.log(`  ${Object.keys(doc.paths[p]).join(',').toUpperCase().padEnd(6)} ${p}`);
