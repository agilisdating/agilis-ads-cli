// Runs the command against the real API in Test mode: reads, plus dry runs that create nothing.
// Needs AGILIS_DEV_TEST_KEY; skipped without it. Refuses a Live key.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/run.js';

const apiKey = process.env.AGILIS_DEV_TEST_KEY ?? '';
const baseURL = process.env.AGILIS_BASE_URL ?? '';

if (apiKey.startsWith('pk_live_')) {
  throw new Error('Refusing to run the integration tests with a Live key. Use a pk_test_ key.');
}

const offerImage = fileURLToPath(new URL('../fixtures/sample-offer.png', import.meta.url));
const eventImage = fileURLToPath(new URL('../fixtures/sample-event.png', import.meta.url));

function future(days: number): string {
  const date = new Date(Date.now() + days * 86_400_000);
  date.setUTCMinutes(0, 0, 0);
  return date.toISOString().replace('.000Z', 'Z');
}

async function agilisAds(...argv: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await run(argv, {
    env: { AGILIS_API_KEY: apiKey, AGILIS_BASE_URL: baseURL },
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
    // A Test key never asks; answer no if it ever did.
    ask: async () => 'n',
  });
  expect(stdout + stderr).not.toContain(apiKey);
  return { code, stdout, stderr };
}

// A refusal sent with HTTP 200 (for example a balance too low) still shows the request was
// understood. A 400 or 422 means the command sent something wrong, so the test fails.
function expectOkOrBusinessRefusal(result: { code: number; stderr: string }): void {
  if (result.code !== 0) expect(result.stderr).toMatch(/\(return code E\d+, HTTP 200\)/);
}

describe.skipIf(apiKey === '')('Test mode', () => {
  it('prints Mode: TEST first and lists categories', async () => {
    const r = await agilisAds('categories');
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout.split('\n')[0]).toBe('Mode: TEST');
    expect(r.stdout.split('\n').length).toBeGreaterThan(2);
  });

  it('lists interests, Offers and Events', async () => {
    const commands = [
      ['interests'],
      ['offers', 'list', '--limit', '5'],
      ['events', 'list', '--limit', '5'],
    ];
    for (const argv of commands) {
      const r = await agilisAds(...argv);
      expect(r.code, `${argv.join(' ')}: ${r.stderr}`).toBe(0);
    }
  });

  it('prints raw JSON with --json', async () => {
    const r = await agilisAds('categories', '--json');
    expect(r.code, r.stderr).toBe(0);
    expect(Array.isArray(JSON.parse(r.stdout).categories)).toBe(true);
  });

  it('estimates an Offer price', async () => {
    const r = await agilisAds(
      ...['offers', 'price', '--start', future(7), '--end', future(9)],
      ...['--location', '51.5074,-0.1278', '--radius', '10'],
    );
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toContain('Estimated cost:');
  });

  it('reads one Offer and its analytics, when the key has an Offer', async (ctx) => {
    const list = await agilisAds('offers', 'list', '--limit', '1', '--json');
    const first = JSON.parse(list.stdout).data?.[0];
    if (first?.offer_id === undefined) {
      ctx.skip(); // this Test key has no Offers yet
      return;
    }
    const id = String(first.offer_id);
    expect((await agilisAds('offers', 'get', id)).code).toBe(0);
    const analytics = await agilisAds('offers', 'analytics', id, '--interval', '7d');
    expect(analytics.code, analytics.stderr).toBe(0);
    expect(analytics.stdout).toContain('in the last 7 days');
  });

  it('gives exit code 1 for an Offer the key cannot read', async () => {
    const r = await agilisAds('offers', 'get', '2000000000');
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('HTTP 404');
  });

  it('checks an Offer with --dry-run', async () => {
    const categories = JSON.parse((await agilisAds('categories', '--json')).stdout);
    const categoryId = String(categories.categories?.[0]?.category_id ?? 1);
    const r = await agilisAds(
      ...['offers', 'create', '--dry-run', '--category', categoryId],
      ...['--title', 'CLI dry run'],
      ...['--description', 'A dry run from the agilis-ads tests. Nothing is created.'],
      ...['--push-title', 'CLI dry run'],
      ...['--push-message', 'A dry run from the agilis-ads tests.'],
      ...['--url', 'https://www.agilis.dating', '--image', offerImage],
      ...['--location', '51.5074,-0.1278', '--radius', '10'],
      ...['--start', future(7), '--end', future(9)],
    );
    expectOkOrBusinessRefusal(r);
    if (r.code === 0) {
      expect(r.stdout).toContain('Dry run: nothing was created, changed or charged.');
    }
  });

  it('checks an Event with --dry-run', async () => {
    const r = await agilisAds(
      ...['events', 'publish', '--dry-run', '--title', 'CLI dry run social'],
      ...['--description', 'A dry run from the agilis-ads tests. Nothing is published.'],
      ...['--venue', 'Test venue', '--address', '1 Test Street', '--city', 'London'],
      ...['--country', 'GB', '--location', '51.5133,-0.13'],
      ...['--start', future(14), '--end', future(14.125)],
      ...['--url', 'https://www.agilis.dating', '--image', eventImage],
    );
    expectOkOrBusinessRefusal(r);
  });

  it('lists webhook endpoints, or is refused for a key that may not manage them', async () => {
    const r = await agilisAds('webhooks', 'list');
    if (r.code !== 0) expect(r.stderr).toContain('HTTP 403');
  });
});
