import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const testsDir = resolve(rootDir, 'tests');
const outDir = resolve(rootDir, '.test-dist');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const testFiles = readdirSync(testsDir)
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => resolve(testsDir, f));

try {
  await esbuild.build({
    entryPoints: testFiles,
    outdir: outDir,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    outExtension: { '.js': '.mjs' },
  });

  const builtFiles = readdirSync(outDir)
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => resolve(outDir, f));

  const res = spawnSync(process.execPath, ['--test', ...builtFiles], {
    stdio: 'inherit',
  });
  process.exitCode = res.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
