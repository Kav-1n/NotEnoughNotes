import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page, TestInfo } from './test.ts';

const SUPPORT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SUPPORT_DIR, '..', '..');

/**
 * Writes `.shots/<NEN_TASK>/<project>-<name>.png` when `SHOTS=1` is set in the environment.
 * Gitignored; used by independent reviewers to inspect visual polish across viewports and themes.
 */
export async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  if (process.env.SHOTS !== '1') {
    return;
  }
  const taskId = (process.env.NEN_TASK?.trim() ?? 'B0').replace(/[^A-Za-z0-9_-]/g, '_');
  const safeName = name.replace(/[^A-Za-z0-9_-]/g, '-');
  const outDir = path.join(ROOT_DIR, '.shots', taskId);
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${testInfo.project.name}-${safeName}.png`);
  await page.screenshot({ path: outFile, fullPage: false });
}
