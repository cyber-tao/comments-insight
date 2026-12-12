import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { unzipSync } from 'fflate';
import { expect, it } from 'vitest';

const run = promisify(execFile);

it('packages the same files identically across time zones without nesting prior output', async () => {
  // Use the actual CLI with isolated output, resolving fflate from the project's node_modules.
  const build = path.resolve('build');
  await fs.mkdir(build, { recursive: true });
  const root = await fs.mkdtemp(path.join(build, 'package-test-'));
  try {
    const dist = path.join(root, 'dist');
    await fs.mkdir(path.join(root, 'scripts'));
    await fs.mkdir(path.join(root, 'src/config'), { recursive: true });
    await fs.copyFile('scripts/package.js', path.join(root, 'scripts/package.js'));
    await fs.copyFile('src/config/locales.json', path.join(root, 'src/config/locales.json'));
    await fs.cp('public', dist, { recursive: true });
    await fs.copyFile('src/manifest.json', path.join(dist, 'manifest.json'));
    await fs.writeFile(path.join(dist, 'content-script.js'), 'void 0;');
    await fs.writeFile(path.join(dist, 'content-script.js.map'), '{}');

    const archive = async (TZ: string) => {
      await run(process.execPath, ['scripts/package.js'], {
        cwd: root,
        env: { ...process.env, TZ },
      });
      return fs.readFile(path.join(dist, 'extension.zip'));
    };
    const utc = await archive('UTC');
    expect((await archive('America/Los_Angeles')).equals(utc)).toBe(true);
    expect((await archive('Asia/Shanghai')).equals(utc)).toBe(true);
    const entries = Object.keys(unzipSync(utc));
    expect(entries).toContain('content-script.js');
    expect(entries).not.toContain('extension.zip');
    expect(entries).not.toContain('content-script.js.map');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
