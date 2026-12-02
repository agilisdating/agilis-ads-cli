import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMANDS } from '../src/commands.js';
import { VERSION } from '../src/version.js';
import { cli, EVENT_IMAGE, LIVE_KEY, OFFER_IMAGE, TEST_KEY } from './helpers.js';
import { EVENT_ARGS, OFFER_ARGS, routes } from './routes.js';

const EVERY_COMMAND: string[][] = [
  ['categories'],
  ['interests'],
  ['offers', 'list'],
  ['offers', 'get', '45'],
  ['offers', 'price', ...OFFER_ARGS.slice(12)],
  ['offers', 'create', ...OFFER_ARGS, '--image', OFFER_IMAGE],
  ['offers', 'pause', '45'],
  ['offers', 'resume', '45'],
  ['offers', 'delete', '45'],
  ['offers', 'analytics', '45'],
  ['events', 'list'],
  ['events', 'get', '3104'],
  ['events', 'preview', ...EVENT_ARGS, '--image', EVENT_IMAGE],
  ['events', 'publish', ...EVENT_ARGS, '--image', EVENT_IMAGE],
  [
    'events',
    'reschedule',
    '3104',
    '--start',
    '2027-10-23T18:30:00Z',
    '--end',
    '2027-10-23T21:30:00Z',
  ],
  ['events', 'cancel', '3104'],
  ['events', 'delete', '3104'],
  ['events', 'analytics', '3104'],
  ['webhooks', 'list'],
  ['webhooks', 'test', 'we_1'],
  ['balance', 'add-test-funds'],
];

describe('the test list', () => {
  it('covers every command', () => {
    const covered = new Set(
      EVERY_COMMAND.map((argv) => COMMANDS.find((c) => argv.join(' ').startsWith(c.path))?.path),
    );
    expect([...covered].sort()).toEqual(COMMANDS.map((c) => c.path).sort());
  });
});

describe('the API key is never printed', () => {
  it.each(EVERY_COMMAND)('%s', async (...argv) => {
    for (const key of [TEST_KEY, LIVE_KEY]) {
      for (const extra of [[], ['--json'], ['--yes']]) {
        const r = await cli([...argv, ...extra], { key, routes, answers: ['y'] });
        expect(r.code, r.stderr).toBe(0);
        expect(r.all).not.toContain(key);
        expect(r.all).not.toContain('SECRET');
        for (const call of r.calls) {
          expect(call.path + call.query.toString()).not.toContain('SECRET');
        }
      }
    }
  });

  it('is not printed when given with --api-key', async () => {
    const r = await cli(['categories', '--api-key', TEST_KEY], { key: null, routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.headers.get('x-api-key')).toBe(TEST_KEY);
    expect(r.all).not.toContain(TEST_KEY);
  });

  it('--api-key wins over AGILIS_API_KEY', async () => {
    const r = await cli(['categories', '--api-key', LIVE_KEY], { key: TEST_KEY, routes });
    expect(r.stdout).toContain('Mode: LIVE');
    expect(r.calls[0]?.headers.get('x-api-key')).toBe(LIVE_KEY);
  });

  it('is hidden even if an API message repeats it', async () => {
    const r = await cli(['offers', 'get', '45', '--json'], {
      routes: {
        'GET /offers/45': {
          status: 401,
          body: { message: `Unknown key ${TEST_KEY}`, key: TEST_KEY },
        },
      },
    });
    expect(r.code).toBe(1);
    expect(r.all).not.toContain(TEST_KEY);
    expect(r.stderr).toContain('Unknown key [hidden]');
  });

  it('is not echoed when it has the wrong form', async () => {
    const r = await cli(['categories'], { key: 'sk_wrong_SECRET123', routes });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('The API key must start with pk_test_ or pk_live_.');
    expect(r.all).not.toContain('SECRET');
    expect(r.calls).toHaveLength(0);
  });

  it('is never written to disk: the source has no file writes', () => {
    const dir = new URL('../src/', import.meta.url);
    for (const file of readdirSync(dir)) {
      const source = readFileSync(new URL(file, dir), 'utf8');
      expect(source, file).not.toMatch(/writeFile|appendFile|createWriteStream|mkdir/);
    }
  });
});

describe('errors', () => {
  it('a refusal sent with HTTP 200 prints the message and the return code, and exits 1', async () => {
    const r = await cli(['offers', 'pause', '45'], {
      routes: {
        'POST /offers/45/pause': { body: { return_code: 'E4', message: 'The offer has ended.' } },
      },
    });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Error: The offer has ended. (return code E4, HTTP 200)');
  });

  it.each([
    [400, 'E1', 'Invalid start time.'],
    [401, undefined, 'Invalid API key.'],
    [403, undefined, 'This key may not do that.'],
    [404, undefined, 'Offer not found.'],
    [409, 'E9', 'Already paused.'],
    [422, 'E2', 'The title is too long.'],
  ])('HTTP %i prints the message and exits 1', async (status, returnCode, message) => {
    const r = await cli(['offers', 'pause', '45'], {
      routes: {
        'POST /offers/45/pause': {
          status,
          body: { ...(returnCode ? { return_code: returnCode } : {}), message },
        },
      },
    });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`Error: ${message}`);
    expect(r.stderr).toContain(`HTTP ${status}`);
    if (returnCode) expect(r.stderr).toContain(`return code ${returnCode}`);
  });

  it('no response exits 1', async () => {
    const r = await cli(['categories', '--base-url', 'http://127.0.0.1:9'], {
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Error:');
  }, 20_000);

  it('no key exits 2 and sends nothing', async () => {
    const r = await cli(['categories'], { key: null, routes });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('No API key: set AGILIS_API_KEY or pass --api-key.');
    expect(r.calls).toHaveLength(0);
  });

  it('an unknown command exits 2', async () => {
    expect((await cli(['offerz'])).code).toBe(2);
    expect((await cli(['offers', 'explode'])).code).toBe(2);
  });

  it('an unknown option exits 2 and sends nothing', async () => {
    const r = await cli(['categories', '--colour', 'red'], { routes });
    expect(r.code).toBe(2);
    expect(r.calls).toHaveLength(0);
  });

  it('a stray argument exits 2', async () => {
    const r = await cli(['offers', 'get', '45', '46'], { routes });
    expect(r.code).toBe(2);
    expect(r.calls).toHaveLength(0);
  });

  it('a bad id or location exits 2', async () => {
    expect((await cli(['offers', 'get', 'abc'], { routes })).code).toBe(2);
    const r = await cli(
      ['offers', 'price', '--location', '51.5', '--radius', '10', '--start', 'a', '--end', 'b'],
      { routes },
    );
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('--location must be latitude,longitude');
  });
});

describe('--help', () => {
  it.each(COMMANDS.map((c) => [c.path]))('%s --help works without a key', async (path) => {
    const r = await cli([...path.split(' '), '--help'], { key: null });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(`Usage: agilis-ads ${path}`);
    expect(r.stdout).toContain('--api-key');
    expect(r.calls).toHaveLength(0);
  });

  it('says which commands have no API dry run, and which ask first with a Live key', async () => {
    for (const command of COMMANDS) {
      const r = await cli([...command.path.split(' '), '--help'], { key: null });
      if (command.dryRun?.kind === 'none') expect(r.stdout).toContain('No dry run:');
      if (command.dryRun?.kind === 'api') expect(r.stdout).toContain('--dry-run');
      if (command.confirms) expect(r.stdout).toContain('type y first');
    }
  });

  it('the main help lists every command', async () => {
    const r = await cli(['--help'], { key: null });
    expect(r.code).toBe(0);
    for (const command of COMMANDS) expect(r.stdout).toContain(command.path);
    expect(r.stdout).toContain('A Live key (pk_live_) makes real, paid changes.');
  });

  it('a group lists its commands', async () => {
    const r = await cli(['events', '--help'], { key: null });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('events publish');
  });

  it('no command prints the help and exits 2', async () => {
    const r = await cli([], { key: null });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('Usage: agilis-ads <command>');
  });

  it('--version matches package.json', async () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(VERSION).toBe(pkg.version);
    const r = await cli(['--version'], { key: null });
    expect(r.stdout.trim()).toBe(VERSION);
  });
});
