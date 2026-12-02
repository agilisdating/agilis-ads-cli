import { describe, expect, it } from 'vitest';
import { cli, EVENT_IMAGE, firstLine, LIVE_KEY, OFFER_IMAGE, TEST_KEY } from './helpers.js';
import { EVENT_ARGS, OFFER_ARGS, routes } from './routes.js';

describe('every command, with a Test key', () => {
  it('categories', async () => {
    const r = await cli(['categories'], { routes });
    expect(r.code).toBe(0);
    expect(firstLine(r.stdout)).toBe('Mode: TEST');
    expect(r.stdout).toContain('1  Retail');
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.method).toBe('GET');
    expect(r.calls[0]?.path).toBe('/categories');
    expect(r.calls[0]?.headers.get('x-api-key')).toBe(TEST_KEY);
  });

  it('interests', async () => {
    const r = await cli(['interests'], { routes });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('3  Cooking');
    expect(r.calls[0]?.path).toBe('/interests');
  });

  it('offers list, with filters and the next cursor', async () => {
    const r = await cli(['offers', 'list', '--status', 'active', '--limit', '5'], { routes });
    expect(r.code).toBe(0);
    const query = r.calls[0]?.query;
    expect(query?.get('offer_status')).toBe('active');
    expect(query?.get('limit')).toBe('5');
    expect(query?.get('environment')).toBe('TEST');
    expect(r.stdout).toContain('45  Active');
    expect(r.stdout).toContain('"Two for one coffee"');
    expect(r.stdout).toContain('More: add --cursor cur_2');
  });

  it('offers list refuses an unknown status before sending anything', async () => {
    const r = await cli(['offers', 'list', '--status', 'running'], { routes });
    expect(r.code).toBe(2);
    expect(r.calls).toHaveLength(0);
  });

  it('offers get', async () => {
    const r = await cli(['offers', 'get', '45'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.path).toBe('/offers/45');
    expect(r.stdout).toContain('Offer 45: "Two for one coffee"');
    expect(r.stdout).toContain('Status: Active');
  });

  it('offers price', async () => {
    const r = await cli(
      [
        'offers',
        'price',
        '--start',
        '2027-07-10T08:00:00Z',
        '--end',
        '2027-07-12T20:30:00Z',
        '--location',
        '51.5074,-0.1278',
        '--radius',
        '10',
        '--gender',
        'Female,Male',
        '--interests',
        '3,4',
      ],
      { routes },
    );
    expect(r.code).toBe(0);
    expect(r.calls[0]?.method).toBe('POST');
    expect(r.calls[0]?.path).toBe('/offers/price-estimate');
    expect(r.calls[0]?.body).toEqual({
      start_datetime: '2027-07-10T08:00:00Z',
      end_datetime: '2027-07-12T20:30:00Z',
      location: [51.5074, -0.1278],
      radius: 10,
      gender: ['Female', 'Male'],
      interests: [3, 4],
      environment: 'TEST',
    });
    expect(r.stdout).toContain('Estimated cost: 1.2 GBP');
    expect(r.stdout).toContain('Members it would reach: 840');
  });

  it('offers create sends the Offer with its image and an idempotency key, without asking', async () => {
    const r = await cli(['offers', 'create', ...OFFER_ARGS, '--image', OFFER_IMAGE], { routes });
    expect(r.code).toBe(0);
    expect(r.questions).toHaveLength(0);
    expect(r.calls).toHaveLength(1);
    const call = r.calls[0]!;
    expect(call.method).toBe('POST');
    expect(call.path).toBe('/offers');
    expect(call.query.get('dry_run')).toBeNull();
    expect(call.headers.get('idempotency-key')).toBeTruthy();
    const body = call.body as Record<string, unknown>;
    expect(body.title).toBe('Two for one coffee');
    expect(body.category_id).toBe('1');
    expect(body.image).toBe('file:sample-offer.png');
    expect(body.payment_method).toBe('B');
    expect(body.environment).toBe('TEST');
    expect(r.stdout).toContain('Created Offer 46: Scheduled');
  });

  it('offers create uses your own idempotency key', async () => {
    const r = await cli(
      ['offers', 'create', ...OFFER_ARGS, '--image', OFFER_IMAGE, '--idempotency-key', 'mine-1'],
      { routes },
    );
    expect(r.calls[0]?.headers.get('idempotency-key')).toBe('mine-1');
  });

  it('offers create refuses a missing required option before sending anything', async () => {
    const r = await cli(['offers', 'create', ...OFFER_ARGS], { routes });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('--image is required.');
    expect(r.calls).toHaveLength(0);
  });

  it('offers pause', async () => {
    const r = await cli(['offers', 'pause', '45'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.method).toBe('POST');
    expect(r.calls[0]?.path).toBe('/offers/45/pause');
    expect(r.stdout).toContain('Offer paused.');
  });

  it('offers resume', async () => {
    const r = await cli(['offers', 'resume', '45'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.path).toBe('/offers/45/resume');
    expect(r.stdout).toContain('Offer resumed.');
  });

  it('offers delete', async () => {
    const r = await cli(['offers', 'delete', '45'], { routes });
    expect(r.code).toBe(0);
    expect(r.questions).toHaveLength(0);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.method).toBe('DELETE');
    expect(r.calls[0]?.query.get('dry_run')).toBeNull();
    expect(r.stdout).toContain('Offer has been deleted.');
  });

  it('offers analytics, in plain words', async () => {
    const r = await cli(['offers', 'analytics', '45'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.path).toBe('/offers/45/analytics');
    expect(r.calls[0]?.query.get('interval')).toBe('30d');
    expect(r.stdout).toContain('Offer 45 (Active): 120 views and 14 clicks in the last 30 days.');
    expect(r.stdout).toContain('By day (Europe/London):');
    expect(r.stdout).toContain('Views by gender: Female 60, Male 40');
    expect(r.stdout).toContain('Some small groups of clicks are hidden to protect members.');
  });

  it('offers analytics takes --interval', async () => {
    const r = await cli(['offers', 'analytics', '45', '--interval', '7d'], { routes });
    expect(r.calls[0]?.query.get('interval')).toBe('7d');
    expect(r.stdout).toContain('in the last 7 days');
  });

  it('events list', async () => {
    const r = await cli(['events', 'list', '--status', 'upcoming'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.query.get('event_status')).toBe('upcoming');
    expect(r.stdout).toContain('3104  scheduled');
  });

  it('events get', async () => {
    const r = await cli(['events', 'get', '3104'], { routes });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Event 3104: "Salsa for beginners"');
    expect(r.stdout).toContain('Category: Classes & workshops');
  });

  it('events preview shows the category, the fee and the image', async () => {
    const r = await cli(['events', 'preview', ...EVENT_ARGS, '--image', EVENT_IMAGE], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.path).toBe('/events/preview');
    const body = r.calls[0]?.body as Record<string, unknown>;
    expect(body.image).toBe('file:sample-event.png');
    expect(body.venue_name).toBe('Bar Salsa');
    expect(r.stdout).toContain('Listing fee: 10 GBP');
    expect(r.stdout).toContain('Image preview: https://example.com/preview.jpg');
    expect(r.stdout).toContain('Preview token: pt_1');
  });

  it('events publish', async () => {
    const r = await cli(['events', 'publish', ...EVENT_ARGS, '--preview-token', 'pt_1'], {
      routes,
    });
    expect(r.code).toBe(0);
    expect(r.calls).toHaveLength(1);
    const body = r.calls[0]?.body as Record<string, unknown>;
    expect(body.preview_token).toBe('pt_1');
    expect(body.payment_method).toBe('B');
    expect(r.calls[0]?.headers.get('idempotency-key')).toBeTruthy();
    expect(r.stdout).toContain('Published Event 3105: Scheduled');
    expect(r.stdout).toContain('Charged: 10 GBP');
  });

  it('events publish needs an image, a preview token or a source Event', async () => {
    const r = await cli(['events', 'publish', ...EVENT_ARGS], { routes });
    expect(r.code).toBe(2);
    expect(r.calls).toHaveLength(0);
  });

  it('events reschedule', async () => {
    const r = await cli(
      [
        'events',
        'reschedule',
        '3104',
        '--start',
        '2027-10-23T18:30:00Z',
        '--end',
        '2027-10-23T21:30:00Z',
      ],
      { routes },
    );
    expect(r.code).toBe(0);
    expect(r.calls[0]?.body).toEqual({
      starts_at: '2027-10-23T18:30:00Z',
      ends_at: '2027-10-23T21:30:00Z',
    });
    expect(r.stdout).toContain('Now: 2027-10-23T18:30:00Z to 2027-10-23T21:30:00Z');
  });

  it('events cancel', async () => {
    const r = await cli(['events', 'cancel', '3104'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.path).toBe('/events/3104/cancel');
    expect(r.stdout).toContain('Event cancelled.');
  });

  it('events delete', async () => {
    const r = await cli(['events', 'delete', '3104'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.method).toBe('DELETE');
    expect(r.stdout).toContain('Event deleted.');
  });

  it('events analytics', async () => {
    const r = await cli(['events', 'analytics', '3104', '--interval', 'all'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.query.get('interval')).toBe('all');
    expect(r.stdout).toContain('Event 3104 (scheduled): 31 clicks since it started.');
    expect(r.stdout).toContain('Members who said they are going: 12');
  });

  it('webhooks list', async () => {
    const r = await cli(['webhooks', 'list'], { routes });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('we_1  enabled  https://example.com/hooks  offer.started');
  });

  it('webhooks test', async () => {
    const r = await cli(['webhooks', 'test', 'we_1', '--type', 'offer.started'], { routes });
    expect(r.code).toBe(0);
    expect(r.calls[0]?.body).toEqual({ type: 'offer.started' });
    expect(r.stdout).toContain('Sent test offer.started as evt_1.');
    expect(r.stdout).toContain('Delivery: delivered (HTTP 200)');
  });

  it('balance add-test-funds', async () => {
    const r = await cli(['balance', 'add-test-funds'], { routes });
    expect(r.code).toBe(0);
    expect(firstLine(r.stdout)).toBe('Mode: TEST');
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.method).toBe('POST');
    expect(r.calls[0]?.path).toBe('/balance/test-funds');
    expect(r.calls[0]?.headers.get('x-api-key')).toBe(TEST_KEY);
    expect(r.calls[0]?.headers.get('idempotency-key')).toBeNull();
    expect(r.calls[0]?.body).toBeUndefined();
    expect([...(r.calls[0]?.query.keys() ?? [])]).toEqual([]);
    expect(r.stdout).toContain('Added 100 GBP of test funds. Nothing was charged.');
    expect(r.stdout).toContain('Test balance: 2391.22 GBP');
    expect(r.stdout).toContain('Organisation Test balance: 2391.22 GBP');
  });

  it('balance add-test-funds with a Live key prints the refusal and exits 1', async () => {
    const message =
      'Test funds can only be added with a Test key. Live balances are topped up in the Ad Portal.';
    const r = await cli(['balance', 'add-test-funds'], {
      key: LIVE_KEY,
      routes: {
        'POST /balance/test-funds': { status: 403, body: { return_code: 'E1', message } },
      },
    });
    expect(r.code).toBe(1);
    expect(firstLine(r.stdout)).toBe('Mode: LIVE');
    expect(r.questions).toHaveLength(0);
    expect(r.calls).toHaveLength(1);
    expect(r.stderr).toContain(`Error: ${message} (return code E1, HTTP 403)`);
  });

  it('balance add-test-funds --json prints the raw response', async () => {
    const r = await cli(['balance', 'add-test-funds', '--json'], { routes });
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(
      (routes['POST /balance/test-funds'] as { body: unknown }).body,
    );
  });

  it('events preview points to test funds when the Test balance is too low', async () => {
    const low = {
      'POST /events/preview': {
        body: {
          return_code: 'S1',
          listing_fee: 10,
          currency: 'GBP',
          balance: 0,
          balance_after: -10,
          balance_sufficient: false,
        },
      },
    };
    const test = await cli(['events', 'preview', ...EVENT_ARGS], { routes: low });
    expect(test.stdout).toContain('Your balance is too low to publish it.');
    expect(test.stdout).toContain('Add free test funds with: agilis-ads balance add-test-funds');
    const live = await cli(['events', 'preview', ...EVENT_ARGS], { key: LIVE_KEY, routes: low });
    expect(live.stdout).toContain('Your balance is too low to publish it.');
    expect(live.stdout).not.toContain('test funds');
  });
});

describe('--dry-run', () => {
  it("offers create uses the API's dry run", async () => {
    const r = await cli(['offers', 'create', ...OFFER_ARGS, '--image', OFFER_IMAGE, '--dry-run'], {
      routes,
    });
    expect(r.code).toBe(0);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.query.get('dry_run')).toBe('true');
    expect(r.stdout).toContain('Dry run: nothing was created, changed or charged.');
    expect(r.stdout).toContain('Price: 1.2 GBP');
    expect(r.stdout).toContain('Balance after: 48.8 GBP');
  });

  it("offers delete uses the API's dry run", async () => {
    const r = await cli(['offers', 'delete', '45', '--dry-run'], { routes });
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.query.get('dry_run')).toBe('true');
    expect(r.stdout).toContain('Unused Time credited to your balance: 0.4 GBP');
  });

  it("events publish uses the API's dry run", async () => {
    const r = await cli(['events', 'publish', ...EVENT_ARGS, '--image', EVENT_IMAGE, '--dry-run'], {
      routes,
    });
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.query.get('dry_run')).toBe('true');
    expect(r.stdout).toContain('Charged now: 10 GBP');
  });

  it("events cancel and delete use the API's dry run", async () => {
    for (const verb of ['cancel', 'delete']) {
      const r = await cli(['events', verb, '3104', '--dry-run'], { routes });
      expect(r.code).toBe(0);
      expect(r.calls).toHaveLength(1);
      expect(r.calls[0]?.query.get('dry_run')).toBe('true');
      expect(r.stdout).toContain('Dry run:');
    }
  });

  it.each([
    [['offers', 'pause', '45'], 'pausing an Offer'],
    [['offers', 'resume', '45'], 'resuming an Offer'],
    [
      [
        'events',
        'reschedule',
        '3104',
        '--start',
        '2027-10-23T18:30:00Z',
        '--end',
        '2027-10-23T21:30:00Z',
      ],
      'rescheduling an Event',
    ],
    [['webhooks', 'test', 'we_1'], 'sending a test webhook'],
    [['balance', 'add-test-funds'], 'adding test funds'],
  ])('%j has no API dry run: it says so and sends nothing', async (argv, what) => {
    const r = await cli([...argv, '--dry-run'], { routes });
    expect(r.code).toBe(2);
    expect(r.calls).toHaveLength(0);
    expect(r.stderr).toContain(`The API has no dry run for ${what}.`);
    expect(r.stderr).toContain('Nothing was sent.');
  });
});

describe('--json', () => {
  it('prints the raw API response, with the mode on stderr', async () => {
    const r = await cli(['offers', 'get', '45', '--json'], { routes });
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual((routes['GET /offers/45'] as { body: unknown }).body);
    expect(firstLine(r.stderr)).toBe('Mode: TEST');
  });

  it('prints the raw dry-run response', async () => {
    const r = await cli(
      ['offers', 'create', ...OFFER_ARGS, '--image', OFFER_IMAGE, '--dry-run', '--json'],
      { routes },
    );
    expect(JSON.parse(r.stdout)).toMatchObject({ dry_run: true, price: 1.2 });
  });

  it('prints the raw error body on an API error', async () => {
    const r = await cli(['offers', 'get', '45', '--json'], {
      routes: { 'GET /offers/45': { status: 404, body: { message: 'Offer not found.' } } },
    });
    expect(r.code).toBe(1);
    expect(JSON.parse(r.stdout)).toEqual({ message: 'Offer not found.' });
  });
});
