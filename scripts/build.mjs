import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const isWatch = process.argv.includes('--watch');

function copyStaticAssets() {
  mkdirSync(distDir, { recursive: true });
  cpSync(resolve(rootDir, 'public'), distDir, { recursive: true });
  mkdirSync(resolve(distDir, 'popup'), { recursive: true });
  cpSync(resolve(rootDir, 'src/popup/popup.html'), resolve(distDir, 'popup/popup.html'));
  cpSync(resolve(rootDir, 'src/popup/popup.css'), resolve(distDir, 'popup/popup.css'));
}

async function runBuild() {
  rmSync(distDir, { recursive: true, force: true });
  copyStaticAssets();

  const shared = {
    outdir: distDir,
    bundle: true,
    platform: 'browser',
    target: ['chrome114'],
    sourcemap: false,
    minify: false,
    logLevel: 'info',
  };

  const esmOptions = {
    ...shared,
    entryPoints: {
      'background/service-worker': resolve(rootDir, 'src/background/service-worker.ts'),
      'popup/popup': resolve(rootDir, 'src/popup/popup.ts'),
    },
    format: 'esm',
  };

  const iifeOptions = {
    ...shared,
    entryPoints: {
      'content/leetcode-content': resolve(rootDir, 'src/content/leetcode-content.ts'),
      'injected/fetch-interceptor': resolve(rootDir, 'src/injected/fetch-interceptor.ts'),
    },
    format: 'iife',
  };

  if (isWatch) {
    const [ctx1, ctx2] = await Promise.all([
      esbuild.context(esmOptions),
      esbuild.context(iifeOptions),
    ]);
    await Promise.all([ctx1.watch(), ctx2.watch()]);
    console.log('Watching for changes...');
  } else {
    await Promise.all([esbuild.build(esmOptions), esbuild.build(iifeOptions)]);
    console.log('Extension built to dist/');
  }
}

runBuild().catch((err) => {
  console.error(err);
  process.exit(1);
});
