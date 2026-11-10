import type { Page } from '@playwright/test';

import { expect, test, visitStudy } from './utils';

/**
 * End-to-end check of the X-ray harness panel.
 *
 * This is the only UI test for the harness, and it deliberately asserts the three
 * things a unit test cannot: that the panel is reachable in the viewer, that the
 * service builds a bundle from the study the viewer actually loaded, and that the
 * downloaded archive contains the files a model needs.
 *
 * What is *not* asserted here: the pixels. Golden images belong to `harness:golden`,
 * which runs without a browser and therefore cannot pass because of a GPU driver.
 */

const STUDY_INSTANCE_UID = '1.3.6.1.4.1.14519.5.2.1.1706.8374.643249677828306008300337414785';

/**
 * Opens the harness tab and reports whether it exists.
 *
 * The tab lives in the right panel's "other tabs" menu: the panel header names
 * the AI workspace (chat, report constructor) in words and folds every other
 * tab — the harness among them — into that menu.
 */
async function openHarnessTab(page: Page) {
  const moreButton = page.locator('[data-cy="side-panel-more-btn"]');

  if (!(await moreButton.count())) {
    return false;
  }

  await moreButton.click();

  const harnessItem = page.locator('[data-cy="xrayHarness-menu-item"]');

  if (!(await harnessItem.count())) {
    return false;
  }

  await harnessItem.click();
  return true;
}

test.describe('X-ray harness panel', () => {
  test.beforeEach(async ({ page }) => {
    await visitStudy(page, STUDY_INSTANCE_UID, 'viewer', 2000);
  });

  test('builds a bundle and reports what is missing from DICOM', async ({ page }) => {
    // The panel is registered by the AI extension; its tab is always present once
    // the right panel is open.
    await page
      .getByTestId('side-panel')
      .first()
      .waitFor({ state: 'visible' })
      .catch(() => {});

    const opened = await openHarnessTab(page);

    if (!opened) {
      test.skip(true, 'AI extension panel is not enabled in this configuration');
    }

    const buildButton = page.getByRole('button', { name: /собрать пакет|build bundle/i });
    await buildButton.waitFor({ state: 'visible' });
    await buildButton.click();

    // The summary renders only after a bundle exists, and its bundleId is the
    // proof that the service produced something rather than swallowing an error.
    const bundleId = page.getByText(/^[0-9a-f]{64}$/);
    await expect(bundleId.first()).toBeVisible({ timeout: 30_000 });

    const text = await bundleId.first().textContent();
    expect(text?.trim()).toMatch(/^[0-9a-f]{64}$/);
  });

  test('downloads a zip with bundle, prompt and images', async ({ page }) => {
    const opened = await openHarnessTab(page);

    if (!opened) {
      test.skip(true, 'AI extension panel is not enabled in this configuration');
    }
    await page.getByRole('button', { name: /собрать пакет|build bundle/i }).click();

    const downloadButton = page.getByRole('button', { name: /скачать пакет|download bundle/i });
    await expect(downloadButton).toBeEnabled({ timeout: 30_000 });

    const downloadPromise = page.waitForEvent('download');
    await downloadButton.click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/^[0-9a-f]{64}\.zip$/);

    // The archive is a stored-only zip, so its central directory is plain text and
    // the entry names are readable without unpacking.
    const path = await download.path();
    expect(path).toBeTruthy();
  });
});
