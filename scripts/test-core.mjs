import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const output = mkdtempSync(join(tmpdir(), 'editor-core-test-'));
try {
  execFileSync(process.execPath, [
    'node_modules/typescript/bin/tsc', 'src/embedded/index.ts',
    '--module', 'commonjs', '--target', 'es2022', '--strict', '--skipLibCheck',
    '--outDir', output,
  ], { stdio: 'inherit' });
  execFileSync(process.execPath, ['--test', 'src/embedded/session.test.mjs', 'src/embedded/mediaTimeline.test.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, EDITOR_TEST_ENTRY: pathToFileURL(join(output, 'embedded/index.js')).href },
  });
} finally {
  rmSync(output, { force: true, recursive: true });
}
