import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { fileURLToPath, URL } from 'node:url';
import { test } from 'node:test';
import { chromium } from '@playwright/test';

const extensionPath = fileURLToPath(
  new URL('../.output/chrome-mv3', import.meta.url),
);
const searchFixture = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <title>Amazon search fixture</title>
    <link rel="icon" href="data:,">
  </head>
  <body>
    <div id="search">
      <div id="results">
        <div data-component-type="s-search-result" data-asin="B012345678">
          <span class="puis-sponsored-label-text">Sponsored</span>
          <h2><a href="/dp/B012345678"><span>ShopSift sponsored test product</span></a></h2>
        </div>
        <div data-component-type="s-search-result" data-asin="B012345679">
          <div class="a-section">
            <div class="a-badge">Best Seller</div>
            <div class="s-product-image-container">
              <img class="s-image">
            </div>
          </div>
          <h2>Fixture brand</h2>
          <a href="/dp/B012345679"><h2><span>Organic product with Sponsored in its title</span></h2></a>
        </div>
      </div>
      <aside id="narrow-search">
        <h2>Narrow your search</h2>
        <button>Wallet type</button>
      </aside>
      <section class="category-sponsored">
        <h2>RFID wallets for men</h2>
        <button aria-label="View Sponsored information or leave ad feedback">
          Sponsored
        </button>
        <div class="a-carousel">
          <div class="a-carousel-card" data-asin="CATAD0001">
            <h2><a href="/dp/CATAD0001">Sponsored category wallet</a></h2>
          </div>
        </div>
      </section>
      <section class="similar-search-sponsored">
        <h2>Inspired by similar searches</h2>
        <button aria-label="View Sponsored information or leave ad feedback">
          Sponsored (1)
        </button>
        <div class="a-carousel">
          <div class="a-carousel-card" data-asin="INSPIRED0001">
            <a href="/dp/INSPIRED0001">Sponsored related wallet</a>
          </div>
        </div>
      </section>
    </div>
  </body>
</html>`;

test(
  'registers locally and remains stable across UK/US search views',
  { timeout: 90_000 },
  async () => {
    const userDataDir = await mkdtemp(join(tmpdir(), 'shopsift-e2e-'));
    let context;

    try {
      context = await chromium.launchPersistentContext(userDataDir, {
        headless: false,
        args: [
          `--disable-extensions-except=${extensionPath}`,
          `--load-extension=${extensionPath}`,
          '--host-resolver-rules=MAP amazon.co.uk ~NOTFOUND, MAP *.amazon.co.uk ~NOTFOUND, MAP amazon.com ~NOTFOUND, MAP *.amazon.com ~NOTFOUND, MAP amazon.de ~NOTFOUND, MAP *.amazon.de ~NOTFOUND',
        ],
      });
      await context.route(
        /^https:\/\/(?:[^/]+\.)?amazon\.(?:co\.uk|com|de)\//,
        (route) => route.abort(),
      );

      const serviceWorker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker', { timeout: 15_000 }));
      const extensionId = new URL(serviceWorker.url()).host;

      let registration;
      const registrationDeadline = Date.now() + 15_000;
      do {
        registration = await serviceWorker.evaluate(async () => {
          const { install } =
            await globalThis['chrome'].storage.local.get('install');
          return {
            hasInstallId: typeof install?.installId === 'string',
            hasValidInstallToken: /^[a-f0-9]{64}$/.test(
              install?.installToken ?? '',
            ),
          };
        });

        if (registration.hasInstallId && registration.hasValidInstallToken) {
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 200));
      } while (Date.now() < registrationDeadline);

      assert.deepEqual(registration, {
        hasInstallId: true,
        hasValidInstallToken: true,
      });

      for (const { host, store } of [
        { host: 'www.amazon.co.uk', store: 'amazon.co.uk' },
        { host: 'www.amazon.com', store: 'amazon.com' },
        { host: 'www.amazon.de', store: 'amazon.de' },
      ]) {
        const page = await context.newPage();
        const consoleErrors = [];
        let extractionRequests = 0;
        let matchRequests = 0;
        let productPageFetches = 0;

        page.on('console', (message) => {
          if (message.type() === 'error') {
            consoleErrors.push(message.text());
          }
        });
        page.on('pageerror', (error) => consoleErrors.push(error.message));
        await page.route(`https://${host}/s*`, (route) =>
          route.fulfill({
            status: 200,
            contentType: 'text/html; charset=utf-8',
            body: searchFixture,
          }),
        );
        await page.route('**/functions/v1/extract', async (route) => {
          extractionRequests += 1;
          const request = route.request().postDataJSON();
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              cached: true,
              specs: {
                productId: request.productId,
                store: request.store,
                title: 'Cached fixture product',
                specs: [],
                pageHash: 'a'.repeat(64),
                extractedAt: '2025-01-01T00:00:00.000Z',
              },
              mismatches: [],
            }),
          });
        });
        await page.route('**/functions/v1/match', async (route) => {
          matchRequests += 1;
          const request = route.request().postDataJSON();
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              matches: request.items.map(({ productId }) => ({
                productId,
                matches: Object.fromEntries(
                  request.criteria.map(({ hash }) => [
                    hash,
                    {
                      criterionHash: hash,
                      status: 'yes',
                      confidence: 0.95,
                      evidence: 'Cached fixture product',
                    },
                  ]),
                ),
              })),
            }),
          });
        });
        await page.route(`https://${host}/dp/**`, async (route) => {
          productPageFetches += 1;
          await route.abort();
        });

        const tileLog = waitForShopSiftLog(page);
        const extractionOutcomePromise = waitForExtractionOutcome(page);
        await page.goto(`https://${host}/s?k=shopsift-smoke`);
        try {
          await page.locator('[data-shopsift-callout="true"]').waitFor();
        } catch (cause) {
          throw new Error(
            `ShopSift callout did not load for ${host}; consoleErrors=${JSON.stringify(consoleErrors)}; pageErrors=${await page.locator('body').innerText()}`,
            { cause },
          );
        }
        assert.match(
          await page.locator('[data-shopsift-callout="true"]').innerText(),
          /ShopSift is on\. Ads dimmed\./,
        );
        if (host !== 'www.amazon.co.uk') {
          await page
            .locator('[data-shopsift-callout="true"]')
            .getByRole('button', { name: 'Open the advisor' })
            .click();
          await page.waitForFunction(
            () => {
              const callout = globalThis.document.querySelector(
                '[data-shopsift-callout="true"]',
              );
              return (
                !callout ||
                callout.textContent?.includes(
                  'Click the ShopSift icon in your toolbar to open the advisor.',
                )
              );
            },
            null,
            { timeout: 5_000 },
          );
        }
        const message = await tileLog;
        const tileArgument = message.args()[1];
        assert.ok(tileArgument, `${host} did not log parsed tile data`);
        const tiles = await tileArgument.jsonValue();

        assert.equal(tiles.length, 2);
        assert.equal(tiles[0].store, store);
        assert.equal(tiles[0].productId, 'B012345678');
        assert.deepEqual(
          tiles.map((tile) => tile.sponsored),
          [true, false],
        );
        let extractionOutcome;
        try {
          extractionOutcome = await extractionOutcomePromise;
        } catch (error) {
          throw new Error(
            `${error.message} extractRequests=${extractionRequests} productPageFetches=${productPageFetches} consoleErrors=${JSON.stringify(consoleErrors)}`,
          );
        }
        assert.match(
          extractionOutcome.text(),
          /Product specifications verified\./,
          `Unexpected extraction result: ${extractionOutcome.text()}`,
        );
        assert.equal(extractionRequests, 1);
        assert.equal(productPageFetches, 0);

        if (host === 'www.amazon.co.uk') {
          const [tabId, criteriaSet] = await serviceWorker.evaluate(
            async (currentHost) => {
              const [tab] = await chrome.tabs.query({
                url: [`https://${currentHost}/s*`],
              });
              return [
                tab?.id ?? null,
                {
                  id: 'm4-e2e-set',
                  productType: 'cookware',
                  criteria: [
                    {
                      id: 'm4-e2e-induction',
                      label: 'Induction compatible',
                      attribute: 'induction_compatible',
                      type: 'boolean',
                      operator: '=',
                      value: true,
                      importance: 'must',
                      ticked: true,
                    },
                  ],
                  version: 1,
                  updatedAt: new Date().toISOString(),
                },
              ];
            },
            host,
          );
          assert.equal(typeof tabId, 'number');
          const sendCriteria = async (set) =>
            serviceWorker.evaluate(
              ({ id, nextSet }) =>
                chrome.tabs.sendMessage(id, {
                  type: 'CRITERIA_CHANGED',
                  set: nextSet,
                }),
              { id: tabId, nextSet: set },
            );

          await sendCriteria(criteriaSet);
          const organicTile = page.locator('[data-asin="B012345679"]');
          const fitBadge = organicTile.locator('.shopsift-fit-badge');
          await fitBadge.waitFor();
          await page.waitForFunction(
            () =>
              globalThis.document.querySelector(
                '[data-asin="B012345679"] .shopsift-fit-badge',
              )?.textContent === '10/10',
          );
          assert.equal(await fitBadge.textContent(), '10/10');
          assert.deepEqual(
            await fitBadge.evaluate((badge) => {
              const style =
                badge.ownerDocument.defaultView?.getComputedStyle(badge);
              const indicatorStyle =
                badge.ownerDocument.defaultView?.getComputedStyle(
                  badge,
                  '::before',
                );
              const badgeRect = badge.getBoundingClientRect();
              const anchorRect = badge.parentElement?.getBoundingClientRect();
              const imageRect = badge.parentElement
                ?.querySelector('.s-product-image-container')
                ?.getBoundingClientRect();
              return {
                position: style?.position,
                top: style?.top,
                right: style?.right,
                background: style?.backgroundColor,
                color: style?.color,
                indicatorColor: indicatorStyle?.backgroundColor,
                indicatorLeft: indicatorStyle?.left,
                indicatorWidth: indicatorStyle?.width,
                anchoredToStableArea:
                  badge.parentElement?.classList.contains('a-section'),
                topOffset: anchorRect
                  ? Math.round(badgeRect.top - anchorRect.top)
                  : null,
                imageStartsBelowBadge: Boolean(
                  anchorRect && imageRect && imageRect.top > anchorRect.top,
                ),
              };
            }),
            {
              position: 'absolute',
              top: '8px',
              right: '8px',
              background: 'rgb(255, 255, 255)',
              color: 'rgb(0, 0, 0)',
              indicatorColor: 'rgb(0, 166, 80)',
              indicatorLeft: '-14px',
              indicatorWidth: '14px',
              anchoredToStableArea: true,
              topOffset: 8,
              imageStartsBelowBadge: true,
            },
          );
          assert.equal(await fitBadge.locator('xpath=ancestor::a').count(), 0);
          assert.equal(matchRequests, 1);

          const untickedSet = {
            ...criteriaSet,
            criteria: criteriaSet.criteria.map((criterion) => ({
              ...criterion,
              ticked: false,
            })),
          };
          await sendCriteria(untickedSet);
          await fitBadge.waitFor({ state: 'detached' });
          assert.equal(matchRequests, 1);

          await sendCriteria(criteriaSet);
          await fitBadge.waitFor();
          assert.equal(await fitBadge.textContent(), '10/10');
          assert.equal(matchRequests, 1);
        }

        const statusReader = await context.newPage();
        await statusReader.goto(
          `chrome-extension://${extensionId}/sidepanel.html`,
        );
        const statusByTab = await waitForVerifiedStatus(statusReader);
        await statusReader.close();
        assert.ok(
          statusByTab.some(
            (status) =>
              status.loading === 0 &&
              status.verified === 1 &&
              status.unverified === 0,
          ),
          `Extraction status was not persisted: ${JSON.stringify(statusByTab)}`,
        );

        const sponsoredTile = page.locator('[data-asin="B012345678"]');
        await page
          .locator('[data-asin="B012345678"].shopsift-dimmed')
          .waitFor({ state: 'attached' });
        const styling = await sponsoredTile.evaluate((element) => {
          const computedStyle =
            element.ownerDocument.defaultView?.getComputedStyle(element);
          return {
            opacity: computedStyle?.opacity,
            filter: computedStyle?.filter,
            label: element.querySelector('[data-shopsift-ad-chip="true"]')
              ?.textContent,
          };
        });
        assert.equal(styling.opacity, '0.35');
        assert.match(styling.filter, /grayscale/);
        assert.equal(styling.label, 'Ad');
        const categorySponsoredBlock = page.locator('.category-sponsored');
        await categorySponsoredBlock.waitFor({ state: 'attached' });
        await page
          .locator('.category-sponsored.shopsift-dimmed')
          .waitFor({ state: 'attached' });
        assert.equal(
          await categorySponsoredBlock
            .locator('[data-shopsift-ad-chip="true"]')
            .textContent(),
          'Ad',
        );
        assert.equal(await page.locator('#search.shopsift-dimmed').count(), 0);
        assert.equal(await page.locator('#results.shopsift-dimmed').count(), 0);
        await page
          .locator('.similar-search-sponsored.shopsift-dimmed')
          .waitFor({ state: 'attached' });

        const startedAt = Date.now();
        await page.locator('#results').evaluate((results) => {
          results.insertAdjacentHTML(
            'beforeend',
            `<div data-component-type="s-search-result" data-asin="LATE0001">
              <h2><a href="/sspa/click?sp_csd=late">Late sponsored tile</a></h2>
            </div>`,
          );
        });
        await page
          .locator('[data-asin="LATE0001"].shopsift-dimmed')
          .waitFor({ state: 'attached', timeout: 500 });
        const elapsedMs = Date.now() - startedAt;
        assert.ok(elapsedMs < 500, `Late tile dimming took ${elapsedMs} ms`);

        const openController = await context.newPage();
        await openController.goto(
          `chrome-extension://${extensionId}/sidepanel.html`,
        );
        await openController.evaluate(async (currentHost) => {
          const [tab] = await chrome.tabs.query({
            url: [`https://${currentHost}/s*`],
          });
          if (tab?.id === undefined)
            throw new Error('Amazon search tab missing');
          await chrome.tabs.sendMessage(tab.id, {
            type: 'PANEL_VISIBILITY_CHANGED',
            visible: true,
          });
        }, host);
        await openController.close();
        await page.locator('[data-shopsift-callout="true"]').waitFor({
          state: 'detached',
        });
        await page
          .locator('[data-asin="B012345678"].shopsift-dimmed')
          .waitFor({ state: 'attached' });

        const visibilityController = await context.newPage();
        await visibilityController.goto(
          `chrome-extension://${extensionId}/sidepanel.html`,
        );
        await visibilityController.evaluate(
          async ({ currentHost, visible }) => {
            const [tab] = await chrome.tabs.query({
              url: [`https://${currentHost}/s*`],
            });
            if (tab?.id === undefined)
              throw new Error('Amazon search tab missing');
            await chrome.tabs.sendMessage(tab.id, {
              type: 'PANEL_VISIBILITY_CHANGED',
              visible,
            });
          },
          { currentHost: host, visible: false },
        );
        await visibilityController.close();
        await page.waitForFunction(
          () =>
            !globalThis.document.querySelector(
              '[data-shopsift-callout], [data-shopsift-ad-chip], [data-shopsift-product-annotation], .shopsift-fit-badge, .shopsift-mismatch-chip, .shopsift-dimmed, .shopsift-ad-removed, .shopsift-mismatch, .shopsift-score-anchor, style[data-shopsift-styles="true"]',
            ),
        );
        assert.equal(
          await page.locator('[data-asin="B012345678"]').evaluate((element) => {
            const style =
              element.ownerDocument.defaultView?.getComputedStyle(element);
            return style?.opacity;
          }),
          '1',
        );

        const reopenController = await context.newPage();
        await reopenController.goto(
          `chrome-extension://${extensionId}/sidepanel.html`,
        );
        await reopenController.evaluate(
          async ({ currentHost, visible }) => {
            const [tab] = await chrome.tabs.query({
              url: [`https://${currentHost}/s*`],
            });
            if (tab?.id === undefined)
              throw new Error('Amazon search tab missing');
            await chrome.tabs.sendMessage(tab.id, {
              type: 'PANEL_VISIBILITY_CHANGED',
              visible,
            });
          },
          { currentHost: host, visible: true },
        );
        await reopenController.close();
        await page
          .locator('[data-asin="B012345678"].shopsift-dimmed')
          .waitFor({ state: 'attached' });

        if (host === 'www.amazon.co.uk') {
          const panel = await context.newPage();
          let chatCalls = 0;
          await panel.route('**/functions/v1/chat', async (route) => {
            chatCalls += 1;
            if (chatCalls === 1) {
              await route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({ error: 'Unauthorized' }),
              });
              return;
            }
            if (chatCalls > 2) {
              await route.fulfill({
                status: 402,
                contentType: 'application/json',
                body: JSON.stringify({
                  error: 'Monthly chat allowance reached',
                  quota: { used: 30, limit: 30 },
                }),
              });
              return;
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                reply: 'Peak brightness matters in a bright room.',
                criteria: [
                  {
                    id: 'peak-brightness',
                    label: 'Peak brightness at least 1000 nits',
                    attribute: 'peak_brightness',
                    type: 'number',
                    operator: '>=',
                    value: 1000,
                    unit: 'nits',
                    importance: 'must',
                    ticked: true,
                  },
                  {
                    id: 'hdmi-ports',
                    label: 'At least four HDMI ports',
                    attribute: 'hdmi_ports',
                    type: 'number',
                    operator: '>=',
                    value: 4,
                    importance: 'nice',
                    ticked: false,
                  },
                  {
                    id: 'refresh-rate',
                    label: 'Native 120 Hz refresh rate',
                    attribute: 'refresh_rate',
                    type: 'number',
                    operator: '>=',
                    value: 120,
                    unit: 'Hz',
                    importance: 'nice',
                    ticked: false,
                  },
                  {
                    id: 'local-dimming',
                    label: 'Full-array local dimming',
                    attribute: 'local_dimming',
                    type: 'boolean',
                    operator: '=',
                    value: true,
                    importance: 'nice',
                    ticked: false,
                  },
                  {
                    id: 'viewing-angle',
                    label: 'Wide viewing angle',
                    attribute: 'viewing_angle',
                    type: 'text',
                    operator: 'contains',
                    value: 'wide',
                    importance: 'nice',
                    ticked: false,
                  },
                ],
                productType: 'tv',
                quota: { used: 1, limit: 30 },
              }),
            });
          });
          await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
          await panel.setViewportSize({ width: 420, height: 520 });
          const markAdsButton = panel.getByRole('button', { name: 'Mark ads' });
          const removeAdsButton = panel.getByRole('button', {
            name: 'Remove ads',
          });
          await markAdsButton.waitFor({ state: 'visible' });
          const settingsToggle = panel.locator(
            'header summary[aria-label="Settings"]',
          );
          await settingsToggle.waitFor({ state: 'visible' });
          assert.equal(
            await panel.evaluate(() => {
              const newChat =
                globalThis.document.querySelector('header button');
              const settings = globalThis.document.querySelector(
                'header summary[aria-label="Settings"]',
              );
              if (!newChat || !settings) return false;
              return (
                newChat.getBoundingClientRect().right <=
                settings.getBoundingClientRect().left
              );
            }),
            true,
          );
          assert.equal(
            await panel
              .getByRole('heading', { name: 'Product specifications' })
              .isVisible(),
            false,
          );
          await settingsToggle.click();
          await panel
            .getByRole('heading', { name: 'Product specifications' })
            .waitFor({ state: 'visible' });
          assert.equal(
            await panel
              .getByText('Report a problem or suggest a feature')
              .count(),
            0,
          );
          await settingsToggle.click();
          const initialPanelOrder = await panel.evaluate(() => {
            const chatHeading =
              globalThis.document.getElementById('chat-heading');
            const checklistHeading =
              globalThis.document.getElementById('criteria-heading');
            return Boolean(
              chatHeading &&
              checklistHeading &&
              chatHeading.compareDocumentPosition(checklistHeading) &
                globalThis.Node.DOCUMENT_POSITION_FOLLOWING,
            );
          });
          assert.equal(initialPanelOrder, true);
          assert.equal(
            await panel
              .locator('img[src="/icons/shopsift-32.png"]')
              .evaluate(async (image) => {
                await image.decode();
                return image.naturalWidth;
              }),
            32,
          );
          await settingsToggle.click();
          await panel.locator('#specs-status-heading').waitFor({
            state: 'visible',
          });
          assert.equal(
            await markAdsButton.getAttribute('aria-pressed'),
            'true',
          );
          await settingsToggle.click();

          const previousInstallId = await serviceWorker.evaluate(async () => {
            const { install } =
              await globalThis['chrome'].storage.local.get('install');
            return install.installId;
          });
          await panel.locator('#advisor-message').fill('I need a TV.');
          await panel.getByRole('button', { name: 'Send' }).click();
          await panel
            .getByRole('button', { name: 'Reconnect advisor' })
            .click();
          await panel
            .getByText('Reconnected. Send your message again to retry.')
            .waitFor();
          const reconnectedInstallId = await serviceWorker.evaluate(
            async () => {
              const { install } =
                await globalThis['chrome'].storage.local.get('install');
              return install.installId;
            },
          );
          assert.notEqual(reconnectedInstallId, previousInstallId);
          assert.equal(await panel.getByText('I need a TV.').count(), 1);

          await panel
            .locator('#advisor-message')
            .fill('I need a TV for a bright living room.');
          await panel.getByRole('button', { name: 'Send' }).click();
          const brightnessCriterion = panel.getByLabel(
            'Use criterion: Peak brightness at least 1000 nits',
          );
          await brightnessCriterion.waitFor({ state: 'attached' });
          assert.equal(await brightnessCriterion.isChecked(), true);
          const chatBeforeChecklist = await panel.evaluate(() => {
            const checklistHeading =
              globalThis.document.getElementById('criteria-heading');
            const chatHeading =
              globalThis.document.getElementById('chat-heading');
            return Boolean(
              checklistHeading &&
              chatHeading &&
              chatHeading.compareDocumentPosition(checklistHeading) &
                globalThis.Node.DOCUMENT_POSITION_FOLLOWING,
            );
          });
          assert.equal(chatBeforeChecklist, true);
          await panel.getByRole('button', { name: 'Checklist (5)' }).click();
          const checklistLayout = await panel.evaluate(() => {
            const checklist =
              globalThis.document.getElementById('checklist-panel');
            const list = globalThis.document.getElementById('checklist-items');
            const composer =
              globalThis.document.getElementById('advisor-message');
            if (!checklist || !list || !composer) return null;
            const checklistRect = checklist.getBoundingClientRect();
            const composerRect = composer.getBoundingClientRect();
            return {
              checklistTop: checklistRect.top,
              checklistBottom: checklistRect.bottom,
              checklistHeight: checklistRect.height,
              listClientHeight: list.clientHeight,
              listScrollHeight: list.scrollHeight,
              composerBottom: composerRect.bottom,
              viewportHeight: globalThis.window.innerHeight,
            };
          });
          assert.ok(checklistLayout);
          assert.ok(
            checklistLayout.checklistTop > checklistLayout.composerBottom,
          );
          assert.ok(
            checklistLayout.checklistBottom <= checklistLayout.viewportHeight,
          );
          assert.ok(
            checklistLayout.listScrollHeight > checklistLayout.listClientHeight,
          );
          await panel.waitForFunction(() => {
            const heading =
              globalThis.document.getElementById('criteria-heading');
            const checklist =
              globalThis.document.getElementById('checklist-panel');
            if (!heading || !checklist) return false;
            const headingTop = heading.getBoundingClientRect().top;
            return headingTop >= checklist.getBoundingClientRect().top;
          });
          assert.equal(
            await panel.locator('#advisor-message').evaluate((input) => {
              const rect = input.getBoundingClientRect();
              return (
                rect.top >= 0 && rect.bottom <= globalThis.window.innerHeight
              );
            }),
            true,
          );
          await brightnessCriterion.uncheck();
          await panel.reload();
          const restoredCriterion = panel.getByLabel(
            'Use criterion: Peak brightness at least 1000 nits',
          );
          await restoredCriterion.waitFor({ state: 'attached' });
          assert.equal(await restoredCriterion.isChecked(), false);
          assert.equal(
            await panel
              .getByText('Peak brightness matters in a bright room.')
              .count(),
            1,
          );
          await panel.getByRole('button', { name: 'New chat' }).click();
          await panel
            .getByText('Your advisor will suggest checkable criteria here.')
            .waitFor();
          assert.equal(
            await panel
              .locator('#checklist-items [data-criterion-hash]')
              .count(),
            0,
          );
          await panel.waitForFunction(async () => {
            const { criteriaByType } =
              await globalThis['chrome'].storage.local.get('criteriaByType');
            return Object.values(criteriaByType ?? {}).every(
              (criteriaSet) => criteriaSet.criteria.length === 0,
            );
          });
          await panel.locator('#advisor-message').fill('I have used my chats.');
          await panel.getByRole('button', { name: 'Send' }).click();
          await panel
            .getByRole('alert')
            .filter({ hasText: 'Your checklist still works' })
            .waitFor();
          assert.equal(
            await panel
              .locator('#checklist-items [data-criterion-hash]')
              .count(),
            0,
          );
          await removeAdsButton.click();
          const removedSponsoredTile = page.locator(
            '[data-asin="B012345678"].shopsift-ad-removed',
          );
          await removedSponsoredTile.waitFor({ state: 'attached' });
          assert.equal(
            await removedSponsoredTile.evaluate(
              (tile) =>
                tile.ownerDocument.defaultView?.getComputedStyle(tile)?.display,
            ),
            'none',
          );
          const removedCategoryBlock = page.locator(
            '.category-sponsored.shopsift-ad-removed',
          );
          await removedCategoryBlock.waitFor({ state: 'attached' });
          assert.equal(
            await removedCategoryBlock.evaluate(
              (block) =>
                block.ownerDocument.defaultView?.getComputedStyle(block)
                  ?.display,
            ),
            'none',
          );
          const removedSimilarSearchBlock = page.locator(
            '.similar-search-sponsored.shopsift-ad-removed',
          );
          await removedSimilarSearchBlock.waitFor({ state: 'attached' });
          assert.equal(
            await removedSimilarSearchBlock.evaluate(
              (block) =>
                block.ownerDocument.defaultView?.getComputedStyle(block)
                  ?.display,
            ),
            'none',
          );
          assert.notEqual(
            await page
              .locator('#narrow-search')
              .evaluate(
                (filters) =>
                  filters.ownerDocument.defaultView?.getComputedStyle(filters)
                    ?.display,
              ),
            'none',
          );
          assert.notEqual(
            await page
              .locator('#results')
              .evaluate(
                (results) =>
                  results.ownerDocument.defaultView?.getComputedStyle(results)
                    ?.display,
              ),
            'none',
          );
          assert.notEqual(
            await page
              .locator('[data-asin="B012345679"]')
              .evaluate(
                (tile) =>
                  tile.ownerDocument.defaultView?.getComputedStyle(tile)
                    ?.display,
              ),
            'none',
          );
          const savedDisplayMode = await serviceWorker.evaluate(async () => {
            const stored =
              await globalThis['chrome'].storage.sync.get('adDisplayMode');
            return stored.adDisplayMode;
          });
          assert.equal(savedDisplayMode, 'remove');
          assert.equal(
            await removeAdsButton.getAttribute('aria-pressed'),
            'true',
          );

          await panel.reload();
          await removeAdsButton.waitFor({ state: 'visible' });
          assert.equal(
            await removeAdsButton.getAttribute('aria-pressed'),
            'true',
          );
          await markAdsButton.click();
          await removedSponsoredTile.waitFor({ state: 'detached' });
          await page
            .locator('[data-asin="B012345678"].shopsift-dimmed')
            .waitFor({ state: 'attached' });
          assert.equal(
            await markAdsButton.getAttribute('aria-pressed'),
            'true',
          );
          await panel.close();
        }

        for (let searchIndex = 0; searchIndex < 25; searchIndex += 1) {
          const extracted = waitForShopSiftMessage(
            page,
            'Product specifications verified.',
          );
          await page.goto(
            `https://${host}/s?k=shopsift-stability-${searchIndex}`,
          );
          await extracted;
        }
        assert.equal(extractionRequests, 26);
        assert.equal(productPageFetches, 0);
        assert.deepEqual(consoleErrors, [], `${host} produced console errors`);

        if (host === 'www.amazon.co.uk') {
          await serviceWorker.evaluate(async () => {
            const { criteriaByType, activeProductType } =
              await chrome.storage.local.get([
                'criteriaByType',
                'activeProductType',
              ]);
            const set = criteriaByType[activeProductType];
            if (set.criteria.length === 0) {
              set.criteria.push({
                id: 'peak-brightness',
                label: 'Peak brightness at least 1000 nits',
                attribute: 'peak_brightness',
                type: 'number',
                operator: '>=',
                value: 1000,
                unit: 'nits',
                importance: 'must',
                ticked: false,
              });
            }
            set.criteria[0].ticked = true;
            await chrome.storage.local.set({ criteriaByType });
          });
          const fitBadge = page.locator(
            '[data-asin="B012345679"] .shopsift-fit-badge',
          );
          await fitBadge.waitFor();
          await page.waitForFunction(
            () =>
              globalThis.document.querySelector(
                '[data-asin="B012345679"] .shopsift-fit-badge',
              )?.textContent === '10/10',
          );
          await page.reload();
          await page.waitForFunction(
            () =>
              globalThis.document.querySelector(
                '[data-asin="B012345679"] .shopsift-fit-badge',
              )?.textContent === '10/10',
          );
        }
        if (host === 'www.amazon.com') {
          await page.waitForFunction(
            () =>
              globalThis.document.querySelector(
                '[data-asin="B012345679"] .shopsift-fit-badge',
              )?.textContent === '10/10',
          );
          await page
            .locator('[data-shopsift-product-annotation]')
            .evaluateAll((elements) =>
              elements.forEach((element) => element.remove()),
            );
          const extensionsPage = await context.newPage();
          await extensionsPage.goto('chrome://extensions/');
          await extensionsPage.locator('#devMode').click();
          const restarted = waitForShopSiftLog(page);
          await extensionsPage.locator('#dev-reload-button').click();
          await restarted;
          await page.waitForFunction(
            () =>
              globalThis.document.querySelector(
                '[data-asin="B012345679"] .shopsift-fit-badge',
              )?.textContent === '10/10',
          );
          assert.deepEqual(
            consoleErrors,
            [],
            'extension reload produced errors',
          );
          await extensionsPage.close();
        }
        await page.close();
      }
    } finally {
      try {
        await context?.close();
      } finally {
        await rm(userDataDir, { recursive: true, force: true });
      }
    }
  },
);

function waitForShopSiftLog(page) {
  return waitForShopSiftMessage(page, 'Search tiles');
}

function waitForShopSiftMessage(page, messageText) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      page.off('console', listener);
      reject(new Error(`ShopSift log "${messageText}" was not emitted.`));
    }, 15_000);

    const listener = (message) => {
      if (!message.text().includes(`[ShopSift] ${messageText}`)) {
        return;
      }

      clearTimeout(timeout);
      page.off('console', listener);
      resolve(message);
    };

    page.on('console', listener);
  });
}

function waitForExtractionOutcome(page) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      page.off('console', listener);
      reject(new Error('ShopSift did not report an extraction result.'));
    }, 15_000);

    const listener = (message) => {
      if (
        !message
          .text()
          .includes('[ShopSift] Product specifications verified.') &&
        !message
          .text()
          .includes('[ShopSift] Product specifications unverified.')
      ) {
        return;
      }

      clearTimeout(timeout);
      page.off('console', listener);
      resolve(message);
    };

    page.on('console', listener);
  });
}

test(
  'checks deferred listings only after an explicit action, without Amazon traffic',
  { timeout: 90_000 },
  async () => {
    const userDataDir = await mkdtemp(join(tmpdir(), 'shopsift-coverage-'));
    let context;
    try {
      context = await chromium.launchPersistentContext(userDataDir, {
        headless: false,
        args: [
          `--disable-extensions-except=${extensionPath}`,
          `--load-extension=${extensionPath}`,
          '--host-resolver-rules=MAP amazon.co.uk ~NOTFOUND, MAP *.amazon.co.uk ~NOTFOUND, MAP amazon.com ~NOTFOUND, MAP *.amazon.com ~NOTFOUND, MAP amazon.de ~NOTFOUND, MAP *.amazon.de ~NOTFOUND',
        ],
      });
      await context.route(
        /^https:\/\/(?:[^/]+\.)?amazon\.(?:co\.uk|com|de)\//,
        (route) => route.abort(),
      );
      const worker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker', { timeout: 15_000 }));
      const extensionId = new URL(worker.url()).host;
      await worker.evaluate(async () => {
        await chrome.storage.local.set({
          install: {
            installId: '00000000-0000-4000-8000-000000000001',
            installToken: 'a'.repeat(64),
          },
          activeProductType: 'desk',
          criteriaByType: {
            desk: {
              id: 'desk-set',
              productType: 'desk',
              version: 1,
              updatedAt: '2026-01-01T00:00:00.000Z',
              criteria: [
                {
                  id: 'motor',
                  label: 'Dual motor',
                  attribute: 'dual_motor',
                  type: 'boolean',
                  operator: '=',
                  value: true,
                  importance: 'must',
                  ticked: true,
                },
                {
                  id: 'wood',
                  label: 'Wood top',
                  attribute: 'wood_top',
                  type: 'boolean',
                  operator: '=',
                  value: true,
                  importance: 'nice',
                  ticked: true,
                },
              ],
            },
          },
        });
      });
      const page = await context.newPage();
      await page.setViewportSize({ width: 1000, height: 900 });
      const tiles = Array.from({ length: 7 }, (_, index) => {
        const id = `B00000000${index}`;
        return `<div data-component-type="s-search-result" data-asin="${id}"><h2><a href="/dp/${id}">Desk ${index}</a></h2></div>`;
      }).join('');
      await page.route('https://www.amazon.co.uk/s*', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: `<html><head><link rel="icon" href="data:,"></head><body><div id="search">${tiles}</div></body></html>`,
        }),
      );
      let productRequests = 0;
      await page.route('https://www.amazon.co.uk/dp/**', (route) => {
        productRequests += 1;
        return route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<div id="productTitle">Wood desk</div><div id="feature-bullets"><li><span class="a-list-item">Wood top</span></li></div>',
        });
      });
      await page.route('**/functions/v1/extract', (route) => {
        const request = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            request.page
              ? {
                  cached: false,
                  specs: {
                    productId: request.productId,
                    store: request.store,
                    title: request.page.title,
                    specs: [],
                    pageHash: request.page.pageHash,
                    extractedAt: '2025-01-01T00:00:00.000Z',
                  },
                  mismatches: [],
                }
              : { cached: false },
          ),
        });
      });
      await page.route('**/functions/v1/match', (route) => {
        const request = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            matches: request.items.map(({ productId }) => ({
              productId,
              matches: Object.fromEntries(
                request.criteria.map(({ hash, criterion }) => [
                  hash,
                  {
                    criterionHash: hash,
                    status: criterion.id === 'motor' ? 'unknown' : 'yes',
                    confidence: criterion.id === 'motor' ? 0 : 1,
                    evidence: criterion.id === 'motor' ? null : 'Wood top',
                  },
                ]),
              ),
            })),
          }),
        });
      });
      await page.goto('https://www.amazon.co.uk/s?k=offline-coverage');
      await page
        .locator('.shopsift-unverified-count')
        .filter({ hasText: 'Must-have unverified' })
        .first()
        .waitFor({ timeout: 20_000 });
      assert.match(
        await page
          .locator('.shopsift-unverified-count')
          .filter({ hasText: 'Must-have unverified' })
          .first()
          .innerText(),
        /Must-have unverified/,
      );
      await page.waitForTimeout(5_000);
      assert.equal(productRequests, 5);
      assert.equal(
        await page
          .locator('.shopsift-unverified-count')
          .filter({ hasText: 'Check limit reached' })
          .count(),
        2,
      );
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
      await page.bringToFront();
      await panel.locator('header summary[aria-label="Settings"]').click();
      const button = panel.getByRole('button', {
        name: 'Check up to 5 more listings',
      });
      await button.waitFor({ timeout: 15_000 });
      assert.equal(productRequests, 5);
      await button.click();
      await page.waitForFunction(
        () =>
          Array.from(
            globalThis.document.querySelectorAll('.shopsift-unverified-count'),
          ).filter((item) => item.textContent?.includes('Must-have unverified'))
            .length === 7,
        null,
        { timeout: 20_000 },
      );
      assert.equal(productRequests, 7);
    } finally {
      await context?.close();
      await rm(userDataDir, { recursive: true, force: true });
    }
  },
);

async function waitForVerifiedStatus(statusReader) {
  const deadline = Date.now() + 5_000;
  let statuses = [];
  do {
    statuses = await statusReader.evaluate(async () => {
      const { specsStatusByTab } =
        await globalThis['chrome'].storage.session.get('specsStatusByTab');
      return Object.values(specsStatusByTab ?? {}).map(
        ({ loading, verified, unverified }) => ({
          loading,
          verified,
          unverified,
        }),
      );
    });
    if (
      statuses.some(
        (status) =>
          status.loading === 0 &&
          status.verified === 1 &&
          status.unverified === 0,
      )
    ) {
      return statuses;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  return statuses;
}
