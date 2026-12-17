// Merges every workspace's vitest `coverage/coverage-final.json` into one
// Istanbul map at `coverage/coverage-final.json`, the input fallow's CRAP
// scoring reads (`fallow --coverage coverage`). Run after `pnpm test`.
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import libCoverage from 'istanbul-lib-coverage';

const root = path.resolve(import.meta.dirname, '..');
const inputs = globSync('{apps,packages}/*/coverage/coverage-final.json', { cwd: root });

if (inputs.length === 0) {
  throw new Error('No coverage-final.json found under apps/* or packages/*; run `pnpm test` first.');
}

const map = libCoverage.createCoverageMap({});
for (const file of inputs) {
  // oxlint-disable-next-line typescript/no-unsafe-argument -- vitest's own coverage-final.json; merge() validates the map shape
  map.merge(JSON.parse(readFileSync(path.join(root, file), 'utf-8')));
}

const outDir = path.join(root, 'coverage');
if (!existsSync(outDir)) {
  mkdirSync(outDir);
}
writeFileSync(path.join(outDir, 'coverage-final.json'), JSON.stringify(map.toJSON()));
process.stdout.write(
  `Merged ${inputs.length} coverage maps (${map.files().length} files) into coverage/coverage-final.json\n`,
);
