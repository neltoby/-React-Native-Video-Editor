import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('the packed editor has both native engines and no host app', () => {
  const output = mkdtempSync(join(tmpdir(), 'editor-package-test-'));
  try {
    execFileSync('pnpm', ['pack', '--pack-destination', output], { stdio: 'pipe' });
    const archives = readdirSync(output).filter(name => name.endsWith('.tgz'));
    assert.equal(archives.length, 1);
    const archive = join(output, archives[0]);
    const paths = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n');
    const config = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/expo-module.config.json'], { encoding: 'utf8' }));
    for (const entry of ['studio.ts', 'studio-ui.ts', 'editor.ts', 'studio-media.ts',
      config.apple.podspecPath, `${config.android.path}/build.gradle`]) {
      assert.ok(paths.includes(`package/${entry}`), `missing ${entry}`);
    }
    for (const path of paths) {
      assert.doesNotMatch(path, /^package\/(App\.tsx$|example\/|native\/|android\/app\/|android\/src\/androidTest\/|ios\/Tests\/)/);
    }
  } finally {
    rmSync(output, { force: true, recursive: true });
  }
});
