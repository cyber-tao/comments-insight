import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requireChromeExecutablePath } from '../scripts/browser-locator.js';

vi.mock('puppeteer', () => ({
  default: { executablePath: vi.fn(), configuration: vi.fn() },
}));

describe('browser cache lookup', () => {
  let cache: string;

  beforeEach(async () => {
    cache = await fs.mkdtemp(path.join(os.tmpdir(), 'browser-cache-test-'));
    vi.stubEnv('PUPPETEER_EXECUTABLE_PATH', undefined);
    vi.mocked(puppeteer.configuration).mockResolvedValue({ cacheDirectory: cache });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(cache, { recursive: true, force: true });
  });

  it.each([
    ['win64', 'chrome-win64/chrome.exe'],
    ['linux', 'chrome-linux64/chrome'],
    [
      'mac_arm',
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    ],
  ])('reuses the %s executable suffix for other cached builds', async (platform, suffix) => {
    const cached = (version: number) =>
      path.join(cache, 'chrome', `${platform}-${version}.0.0`, suffix);
    const createExecutable = async (filename: string) => {
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, '');
    };
    vi.mocked(puppeteer.executablePath).mockResolvedValue(cached(101));
    await createExecutable(cached(99));
    await createExecutable(cached(100));
    expect(await requireChromeExecutablePath()).toBe(cached(100));
    await createExecutable(cached(101));
    expect(await requireChromeExecutablePath()).toBe(cached(101));
    vi.stubEnv('PUPPETEER_EXECUTABLE_PATH', cached(99));
    expect(await requireChromeExecutablePath()).toBe(cached(99));
  });
});
