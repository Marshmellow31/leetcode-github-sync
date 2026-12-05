import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const releaseDir = resolve(rootDir, 'release');

const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));

mkdirSync(releaseDir, { recursive: true });
const zipName = `${pkg.name}-v${pkg.version}.zip`;
const zipPath = resolve(releaseDir, zipName);
rmSync(zipPath, { force: true });

const res = spawnSync('zip', ['-r', '-q', zipPath, '.'], {
  cwd: distDir,
  stdio: 'inherit',
});

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

console.log(`Packaged extension archive at release/${zipName}`);
