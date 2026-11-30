import { describe, expect, it } from 'vitest';
import { cli, EVENT_IMAGE, firstLine, LIVE_KEY, OFFER_IMAGE } from './helpers.js';
import { EVENT_ARGS, OFFER_ARGS, routes } from './routes.js';

const live = { key: LIVE_KEY, routes };
const createOffer = ['offers', 'create', ...OFFER_ARGS, '--image', OFFER_IMAGE];
const publishEvent = ['events', 'publish', ...EVENT_ARGS, '--image', EVENT_IMAGE];

describe('Live confirmation', () => {
  it('prints Mode: LIVE first', async () => {
    const r = await cli(['categories'], live);
    expect(firstLine(r.stdout)).toBe('Mode: LIVE');
    expect(r.calls[0]?.query.get('environment')).toBeNull();
  });

  it('offers create shows the price from a dry run, and creates on y', async () => {
    const r = await cli(createOffer, { ...live, answers: ['y'] });
    expect(r.code).toBe(0);
    expect(r.questions).toEqual(['Create this Offer? Type y to continue: ']);
    expect(r.stderr).toContain('This creates a Live Offer.');
    expect(r.stderr).toContain('Price: 1.2 GBP');
    expect(r.stderr).toContain('Balance after: 48.8 GBP');
    expect(r.calls).toHaveLength(2);
    expect(r.calls[0]?.query.get('dry_run')).toBe('true');
    expect(r.calls[1]?.query.get('dry_run')).toBeNull();
    expect((r.calls[1]?.body as Record<string, unknown>).environment).toBe('LIVE');
    expect(r.stdout).toContain('Created Offer 46');
    // The price is shown before the question.
    expect(r.all.indexOf('Price: 1.2 GBP')).toBeLessThan(r.all.indexOf('Create this Offer?'));
  });

  it.each([['n'], [''], ['no'], [null]])('offers create does nothing on %j', async (answer) => {
    const r = await cli(createOffer, { ...live, answers: [answer] });
    expect(r.code).toBe(3);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.query.get('dry_run')).toBe('true');
    expect(r.stderr).toContain('Not confirmed: nothing was changed.');
  });

  it('accepts Y and yes', async () => {
    for (const answer of ['Y', 'yes', ' y ']) {
      const r = await cli(createOffer, { ...live, answers: [answer] });
      expect(r.code).toBe(0);
      expect(r.calls).toHaveLength(2);
    }
  });

  it('--yes skips the question and the check', async () => {
    const r = await cli([...createOffer, '--yes'], live);
    expect(r.code).toBe(0);
    expect(r.questions).toHaveLength(0);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.query.get('dry_run')).toBeNull();
  });

  it('--dry-run with a Live key only checks, and does not ask', async () => {
    const r = await cli([...createOffer, '--dry-run'], live);
    expect(r.code).toBe(0);
    expect(r.questions).toHaveLength(0);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]?.query.get('dry_run')).toBe('true');
  });

  it('a refused dry run stops before the question', async () => {
    const r = await cli(createOffer, {
      key: LIVE_KEY,
      answers: ['y'],
      routes: {
        'POST /offers': { body: { return_code: 'E3', message: 'Your balance is too low.' } },
      },
    });
    expect(r.code).toBe(1);
    expect(r.questions).toHaveLength(0);
    expect(r.calls).toHaveLength(1);
    expect(r.stderr).toContain('Error: Your balance is too low. (return code E3, HTTP 200)');
  });

  it('offers delete shows the Offer and the credit, and deletes on y', async () => {
    const r = await cli(['offers', 'delete', '45'], { ...live, answers: ['y'] });
    expect(r.code).toBe(0);
    expect(r.stderr).toContain('This deletes Live Offer 45: "Two for one coffee" (Active).');
    expect(r.stderr).toContain('Unused Time credited to your balance: 0.4 GBP');
    expect(r.stderr).toContain('This cannot be undone.');
    expect(r.calls.map((c) => `${c.method} ${c.query.get('dry_run') ?? ''}`)).toEqual([
      'GET ',
      'DELETE true',
      'DELETE ',
    ]);
  });

  it('offers delete does nothing on n', async () => {
    const r = await cli(['offers', 'delete', '45'], { ...live, answers: ['n'] });
    expect(r.code).toBe(3);
    expect(r.calls.filter((c) => c.method === 'DELETE' && !c.query.get('dry_run'))).toHaveLength(0);
  });

  it('events publish shows the fee from a dry run, and publishes on y', async () => {
    const r = await cli(publishEvent, { ...live, answers: ['y'] });
    expect(r.code).toBe(0);
    expect(r.questions).toEqual(['Publish this Event? Type y to continue: ']);
    expect(r.stderr).toContain('Listing fee: 10 GBP');
    expect(r.stderr).toContain('Balance after: 40 GBP');
    expect(r.calls).toHaveLength(2);
    expect(r.calls[0]?.query.get('dry_run')).toBe('true');
    expect(r.calls[1]?.query.get('dry_run')).toBeNull();
  });

  it('events publish does nothing on n', async () => {
    const r = await cli(publishEvent, { ...live, answers: ['n'] });
    expect(r.code).toBe(3);
    expect(r.calls).toHaveLength(1);
  });

  it.each([
    ['cancel', 'POST', 'This cancels Live Event 3104: "Salsa for beginners"'],
    ['delete', 'DELETE', 'This deletes Live Event 3104: "Salsa for beginners"'],
  ])('events %s shows the Event and acts on y only', async (verb, method, shown) => {
    const yes = await cli(['events', verb, '3104'], { ...live, answers: ['y'] });
    expect(yes.code).toBe(0);
    expect(yes.stderr).toContain(shown);
    expect(yes.calls.filter((c) => c.method === method)).toHaveLength(2);

    const no = await cli(['events', verb, '3104'], { ...live, answers: ['n'] });
    expect(no.code).toBe(3);
    const real = no.calls.filter((c) => c.method === method && !c.query.get('dry_run'));
    expect(real).toHaveLength(0);
  });

  it('--yes skips the question for deletes too', async () => {
    const r = await cli(['events', 'delete', '3104', '--yes'], live);
    expect(r.code).toBe(0);
    expect(r.questions).toHaveLength(0);
    expect(r.calls).toHaveLength(1);
  });

  it('changes that neither spend nor delete do not ask', async () => {
    for (const argv of [
      ['offers', 'pause', '45'],
      ['offers', 'resume', '45'],
      ['events', 'preview', ...EVENT_ARGS, '--image', EVENT_IMAGE],
      ['webhooks', 'test', 'we_1'],
      ['offers', 'price', ...OFFER_ARGS.slice(12)],
    ]) {
      const r = await cli(argv, live);
      expect(r.code, argv.join(' ')).toBe(0);
      expect(r.questions).toHaveLength(0);
    }
  });
});
