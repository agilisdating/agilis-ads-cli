import type {
  Agilis,
  CreateOfferParams,
  EstimateOfferPriceParams,
  PreviewEventParams,
  PublishEventParams,
} from '@agilisdating/ads';
import {
  UsageError,
  parseChoice,
  parseCrop,
  parseId,
  parseIdList,
  parseInteger,
  parseList,
  parseLocation,
  parseNumber,
  requireValue,
} from './values.js';

export type OptionValue = string | boolean | string[] | undefined;

export interface OptionSpec {
  type: 'string' | 'boolean';
  multiple?: boolean;
  /** The placeholder shown in --help, for example <id>. */
  value?: string;
  description: string;
  required?: boolean;
}

/** What a command does with --dry-run. Commands that change nothing have no dryRun. */
export type DryRunSupport =
  | { kind: 'api' }
  | {
      kind: 'none';
      /** Shown in --help and when --dry-run is given. */
      reason: string;
    };

export interface Context {
  client: Agilis;
  args: string[];
  opts: Record<string, OptionValue>;
  dryRun: boolean;
  /** True for a Live key. */
  live: boolean;
  /** True when this change needs the person to type y first: a Live key, no --yes, no --dry-run. */
  mustConfirm: boolean;
  /** Prints the lines, asks the question, and throws NotConfirmed unless the answer is y. */
  confirm(lines: string[], question: string): Promise<void>;
  /** Prints `data` as JSON with --json, or else the lines. */
  result(data: unknown, lines: () => string[]): void;
}

export interface Command {
  path: string;
  args?: string;
  summary: string;
  options?: Record<string, OptionSpec>;
  dryRun?: DryRunSupport;
  /** What the Live confirmation shows, for --help. */
  confirms?: string;
  notes?: string[];
  run(ctx: Context): Promise<void>;
}

type Data = Record<string, unknown>;

const INTERVALS = ['24h', '7d', '30d', '60d', '90d', 'all'] as const;
const OFFER_STATUSES = ['awaiting_payment', 'active', 'paused', 'ended'] as const;
const EVENT_STATUSES = ['upcoming', 'scheduled', 'rescheduled', 'cancelled', 'ended'] as const;
const BUTTONS = [
  'claim_offer',
  'visit_website',
  'install_app',
  'book_now',
  'get_directions',
  'custom',
] as const;
const WEBHOOK_TYPES = [
  'offer.created',
  'offer.payment_succeeded',
  'offer.payment_failed',
  'offer.started',
  'offer.paused',
  'offer.resumed',
  'offer.ended',
  'offer.deleted',
  'offer.disabled',
  'offer.enabled',
  'event.published',
  'event.updated',
  'event.rescheduled',
  'event.cancelled',
  'event.deleted',
  'event.ended',
  'balance.topped_up',
  'balance.low',
  'invoice.created',
  'terms.version_issued',
] as const;

// Option values -------------------------------------------------------------------------------

function str(ctx: Context, name: string): string | undefined {
  const value = ctx.opts[name];
  return typeof value === 'string' ? value : undefined;
}

function req(ctx: Context, name: string): string {
  return requireValue(str(ctx, name), `--${name}`);
}

function list(ctx: Context, name: string): string[] | undefined {
  const value = ctx.opts[name];
  return Array.isArray(value) ? value : typeof value === 'string' ? [value] : undefined;
}

function interval(ctx: Context): (typeof INTERVALS)[number] {
  return parseChoice(str(ctx, 'interval') ?? '30d', '--interval', INTERVALS);
}

function limit(ctx: Context): number | undefined {
  const value = str(ctx, 'limit');
  return value === undefined ? undefined : parseInteger(value, '--limit');
}

// Output helpers ------------------------------------------------------------------------------

function money(amount: unknown, currency: unknown): string {
  if (amount === undefined || amount === null) return 'not given';
  return typeof currency === 'string' && currency !== '' ? `${amount} ${currency}` : `${amount}`;
}

function plural(count: unknown, word: string): string {
  return `${count ?? 0} ${word}${count === 1 ? '' : 's'}`;
}

function period(value: string): string {
  if (value === 'all') return 'since it started';
  if (value === '24h') return 'in the last 24 hours';
  return `in the last ${value.replace('d', '')} days`;
}

function quoted(text: unknown): string {
  return typeof text === 'string' ? `"${text}"` : '(no title)';
}

function more(data: Data): string[] {
  const pagination = data.pagination as Data | undefined;
  if (pagination?.has_more && typeof pagination.next_cursor === 'string') {
    return [`More: add --cursor ${pagination.next_cursor}`];
  }
  return [];
}

/** In Test mode, where to get more Test balance. */
const TEST_FUNDS_HINT = 'Add free test funds with: agilis-ads balance add-test-funds';

function dryRunLine(): string {
  return 'Dry run: nothing was created, changed or charged.';
}

// Shared options ------------------------------------------------------------------------------

const listOptions: Record<string, OptionSpec> = {
  limit: { type: 'string', value: '<n>', description: 'Page size, 1 to 100 (default 20).' },
  cursor: { type: 'string', value: '<cursor>', description: 'The cursor from the previous page.' },
  'created-after': {
    type: 'string',
    value: '<time>',
    description: 'Only items created at or after this time (ISO 8601, UTC).',
  },
  'created-before': {
    type: 'string',
    value: '<time>',
    description: 'Only items created at or before this time (ISO 8601, UTC).',
  },
};

const intervalOption: Record<string, OptionSpec> = {
  interval: {
    type: 'string',
    value: '<period>',
    description: 'One of 24h, 7d, 30d, 60d, 90d or all (default 30d).',
  },
};

const targetingOptions: Record<string, OptionSpec> = {
  location: {
    type: 'string',
    value: '<lat,lng>',
    required: true,
    description: 'Where the Offer is shown: latitude,longitude, for example 51.5074,-0.1278.',
  },
  radius: { type: 'string', value: '<miles>', required: true, description: 'Miles, 5 to 30.' },
  gender: {
    type: 'string',
    multiple: true,
    value: '<gender>',
    description: 'Male, Female, Non-binary or All. Repeat it or use commas. Default: everyone.',
  },
  interests: {
    type: 'string',
    multiple: true,
    value: '<ids>',
    description: 'Interest ids from `agilis-ads interests`, comma-separated. Default: no filter.',
  },
  start: {
    type: 'string',
    value: '<time>',
    required: true,
    description: 'Start, ISO 8601 UTC, for example 2027-07-10T08:00:00Z.',
  },
  end: { type: 'string', value: '<time>', required: true, description: 'End, ISO 8601 UTC.' },
};

function targeting(ctx: Context) {
  return {
    location: parseLocation(req(ctx, 'location')),
    radius: parseInteger(req(ctx, 'radius'), '--radius'),
    gender: parseList(list(ctx, 'gender')) as EstimateOfferPriceParams['gender'],
    interests: parseIdList(list(ctx, 'interests'), '--interests'),
  };
}

const eventOptions: Record<string, OptionSpec> = {
  title: { type: 'string', value: '<text>', required: true, description: 'Up to 120 characters.' },
  description: {
    type: 'string',
    value: '<text>',
    required: true,
    description: 'Up to 5,000 characters.',
  },
  venue: { type: 'string', value: '<name>', required: true, description: 'The venue name.' },
  address: { type: 'string', value: '<text>', required: true, description: 'Street address.' },
  city: { type: 'string', value: '<city>', required: true, description: 'For example London.' },
  country: {
    type: 'string',
    value: '<code>',
    required: true,
    description: 'ISO 3166-1 alpha-2, for example GB.',
  },
  location: {
    type: 'string',
    value: '<lat,lng>',
    required: true,
    description: 'The venue: latitude,longitude.',
  },
  start: {
    type: 'string',
    value: '<time>',
    required: true,
    description: 'Starts at, ISO 8601 UTC.',
  },
  end: { type: 'string', value: '<time>', required: true, description: 'Ends at, ISO 8601 UTC.' },
  url: { type: 'string', value: '<url>', required: true, description: 'Your booking page.' },
  'advertised-name': {
    type: 'string',
    value: '<name>',
    description: 'The business name members see, instead of your trading name.',
  },
  'price-min': { type: 'string', value: '<amount>', description: 'Lowest ticket price.' },
  'price-max': { type: 'string', value: '<amount>', description: 'Highest ticket price.' },
  currency: {
    type: 'string',
    value: '<code>',
    description: 'Ticket price currency, for example GBP.',
  },
  image: {
    type: 'string',
    value: '<file>',
    description: 'JPG or PNG, up to 10 MB, at least 1280 x 720.',
  },
  crop: { type: 'string', value: '<x,y,w>', description: 'With --image: the 16:9 area to use.' },
  'preview-token': {
    type: 'string',
    value: '<token>',
    description: 'From `events preview`: publish exactly the image you checked.',
  },
  'source-event': {
    type: 'string',
    value: '<event_id>',
    description: "Reuse the image of one of your organisation's Events.",
  },
};

function eventFields(ctx: Context, required: boolean): PublishEventParams {
  const get = required ? (name: string) => req(ctx, name) : (name: string) => str(ctx, name);
  const location = get('location');
  const params: Data = {
    title: get('title'),
    description: get('description'),
    venue_name: get('venue'),
    address: get('address'),
    city: get('city'),
    country_code: get('country'),
    location: location === undefined ? undefined : parseLocation(location),
    starts_at: get('start'),
    ends_at: get('end'),
    url: get('url'),
    advertised_name: str(ctx, 'advertised-name'),
    currency: str(ctx, 'currency'),
    image: str(ctx, 'image'),
    preview_token: str(ctx, 'preview-token'),
  };
  const priceMin = str(ctx, 'price-min');
  const priceMax = str(ctx, 'price-max');
  const crop = str(ctx, 'crop');
  const source = str(ctx, 'source-event');
  if (priceMin !== undefined) params.price_min = parseNumber(priceMin, '--price-min');
  if (priceMax !== undefined) params.price_max = parseNumber(priceMax, '--price-max');
  if (crop !== undefined) params.crop = parseCrop(crop);
  if (source !== undefined) params.source_event_id = parseId(source, '--source-event');
  for (const key of Object.keys(params)) if (params[key] === undefined) delete params[key];
  return params as unknown as PublishEventParams;
}

// Commands ------------------------------------------------------------------------------------

const categories: Command = {
  path: 'categories',
  summary: 'List the Offer categories.',
  async run(ctx) {
    const data = await ctx.client.categories.list();
    ctx.result(data, () =>
      (data.categories ?? []).map((c) => `${c.category_id}  ${c.category_name}`),
    );
  },
};

const interests: Command = {
  path: 'interests',
  summary: 'List the interests an Offer can target.',
  async run(ctx) {
    const data = await ctx.client.interests.list();
    ctx.result(data, () =>
      (data.interests ?? []).map((i) => `${i.interest_id}  ${i.interest_name}`),
    );
  },
};

const offersList: Command = {
  path: 'offers list',
  summary: 'List your Offers.',
  options: {
    status: {
      type: 'string',
      value: '<status>',
      description: 'awaiting_payment, active, paused or ended.',
    },
    ...listOptions,
  },
  async run(ctx) {
    const status = str(ctx, 'status');
    const data = await ctx.client.offers.list({
      limit: limit(ctx),
      cursor: str(ctx, 'cursor'),
      offer_status:
        status === undefined ? undefined : parseChoice(status, '--status', OFFER_STATUSES),
      created_after: str(ctx, 'created-after'),
      created_before: str(ctx, 'created-before'),
    });
    ctx.result(data, () => {
      const rows = (data.data ?? []).map(
        (o) =>
          `${o.offer_id}  ${o.offer_status}  ${o.start_datetime} to ${o.expiry_datetime}  ${quoted(o.title)}`,
      );
      return [...(rows.length ? rows : ['No Offers.']), ...more(data)];
    });
  },
};

const offersGet: Command = {
  path: 'offers get',
  args: '<offer_id>',
  summary: 'Show one Offer.',
  async run(ctx) {
    const id = parseId(ctx.args[0], 'offer_id');
    const o = await ctx.client.offers.get(id);
    ctx.result(o, () => [
      `Offer ${o.offer_id}: ${quoted(o.title)}`,
      `Status: ${o.offer_status}${o.status === 'disabled' ? ' (disabled by Agilis)' : ''}`,
      `Category: ${o.category}`,
      `Runs: ${o.start_datetime} to ${o.expiry_datetime}`,
      `Where: ${o.latitude},${o.longitude}, ${o.radius} miles`,
      `Link: ${o.url}`,
    ]);
  },
};

const offersPrice: Command = {
  path: 'offers price',
  summary: 'Estimate the price of an Offer. Nothing is created or charged.',
  options: targetingOptions,
  async run(ctx) {
    const data = await ctx.client.offers.estimatePrice({
      start_datetime: req(ctx, 'start'),
      end_datetime: req(ctx, 'end'),
      ...targeting(ctx),
    });
    ctx.result(data, () => [
      `Estimated cost: ${money(data.estimated_cost, data.currency)}`,
      `Members it would reach: ${data.matching_users ?? 'not given'}`,
      `Ad Units: ${data.ad_units ?? data.price_estimate}`,
      ...(data.matching_users === 0
        ? ['No members match: widen the radius or broaden the targeting.']
        : []),
    ]);
  },
};

function offerParams(ctx: Context): CreateOfferParams {
  const button = str(ctx, 'button');
  const params: Data = {
    category_id: parseId(req(ctx, 'category'), '--category'),
    title: req(ctx, 'title'),
    description: req(ctx, 'description'),
    terms_and_conditions: str(ctx, 'terms'),
    advertised_name: str(ctx, 'advertised-name'),
    push_notification_title: req(ctx, 'push-title'),
    push_notification_message: req(ctx, 'push-message'),
    button_preset: button === undefined ? undefined : parseChoice(button, '--button', BUTTONS),
    button_text: str(ctx, 'button-text'),
    url: req(ctx, 'url'),
    image: req(ctx, 'image'),
    ...targeting(ctx),
    start_datetime: req(ctx, 'start'),
    expiry_datetime: req(ctx, 'end'),
    payment_method: parseChoice(str(ctx, 'payment') ?? 'B', '--payment', ['B', 'E'] as const),
  };
  for (const key of Object.keys(params)) if (params[key] === undefined) delete params[key];
  return params as unknown as CreateOfferParams;
}

function offerCheckLines(check: Data): string[] {
  const lines = [`Price: ${money(check.price, check.currency)}`];
  if (check.matching_members !== undefined) {
    lines.push(`Members it would reach: ${check.matching_members}`);
  }
  if (check.balance_after !== undefined) {
    lines.push(
      `Paid from your balance. Balance after: ${money(check.balance_after, check.currency)}`,
    );
  }
  if (check.card_amount !== undefined) {
    lines.push(`Paid by card link: ${money(check.card_amount, check.currency)}`);
  }
  return lines;
}

const offersCreate: Command = {
  path: 'offers create',
  summary: 'Create an Offer. With a Live key it is real and paid.',
  options: {
    category: {
      type: 'string',
      value: '<id>',
      required: true,
      description: 'Category id from `agilis-ads categories`.',
    },
    title: { type: 'string', value: '<text>', required: true, description: 'Up to 40 characters.' },
    description: {
      type: 'string',
      value: '<text>',
      required: true,
      description: 'Up to 500 characters.',
    },
    terms: { type: 'string', value: '<text>', description: 'Terms and conditions, up to 500.' },
    'advertised-name': {
      type: 'string',
      value: '<name>',
      description: 'The business name members see, instead of your trading name.',
    },
    'push-title': {
      type: 'string',
      value: '<text>',
      required: true,
      description: 'The notification title.',
    },
    'push-message': {
      type: 'string',
      value: '<text>',
      required: true,
      description: 'The notification message, 5 to 150 characters.',
    },
    button: {
      type: 'string',
      value: '<preset>',
      description:
        'claim_offer (default), visit_website, install_app, book_now, get_directions or custom.',
    },
    'button-text': { type: 'string', value: '<text>', description: 'With --button custom.' },
    url: { type: 'string', value: '<url>', required: true, description: 'Your Offer page.' },
    image: {
      type: 'string',
      value: '<file>',
      required: true,
      description: 'JPG, PNG or GIF, up to 5 MB (1080 x 1080 is best).',
    },
    ...targetingOptions,
    payment: {
      type: 'string',
      value: '<B|E>',
      description: 'B: from your balance (default). E: a card payment link by email.',
    },
    'idempotency-key': {
      type: 'string',
      value: '<key>',
      description: 'Your own key, to make the command safe to repeat.',
    },
  },
  dryRun: { kind: 'api' },
  confirms: 'the price and the balance after (or the card amount), from a dry run',
  async run(ctx) {
    const params = offerParams(ctx);
    const idempotencyKey = str(ctx, 'idempotency-key');
    if (ctx.dryRun) {
      const check = await ctx.client.offers.create(params, { dryRun: true });
      ctx.result(check, () => [dryRunLine(), ...offerCheckLines(check as Data)]);
      return;
    }
    if (ctx.mustConfirm) {
      const check = (await ctx.client.offers.create(params, { dryRun: true })) as Data;
      await ctx.confirm(
        [
          'This creates a Live Offer. Members will see it and it is paid for now.',
          ...offerCheckLines(check),
        ],
        'Create this Offer?',
      );
    }
    const data = await ctx.client.offers.create(params, { idempotencyKey });
    ctx.result(data, () => [
      `Created Offer ${data.offer_id}: ${data.status}`,
      ...(data.payment_url ? [`Pay by card: ${data.payment_url}`] : []),
    ]);
  },
};

const offersPause: Command = {
  path: 'offers pause',
  args: '<offer_id>',
  summary: 'Pause an Offer: members stop seeing it until it is resumed.',
  dryRun: { kind: 'none', reason: 'The API has no dry run for pausing an Offer.' },
  async run(ctx) {
    const id = parseId(ctx.args[0], 'offer_id');
    const data = await ctx.client.offers.pause(id);
    ctx.result(data, () => [data.message ?? `Offer ${id} paused.`]);
  },
};

const offersResume: Command = {
  path: 'offers resume',
  args: '<offer_id>',
  summary: 'Resume a paused Offer.',
  dryRun: { kind: 'none', reason: 'The API has no dry run for resuming an Offer.' },
  async run(ctx) {
    const id = parseId(ctx.args[0], 'offer_id');
    const data = await ctx.client.offers.resume(id);
    ctx.result(data, () => [data.message ?? `Offer ${id} resumed.`]);
  },
};

function refundLines(check: Data): string[] {
  const lines: string[] = [];
  if (typeof check.message === 'string') lines.push(check.message);
  if (check.refund !== undefined && check.refund !== null) {
    lines.push(`Unused Time credited to your balance: ${money(check.refund, check.currency)}`);
  }
  return lines;
}

const offersDelete: Command = {
  path: 'offers delete',
  args: '<offer_id>',
  summary: 'Delete an Offer. This cannot be undone.',
  dryRun: { kind: 'api' },
  confirms: 'the Offer, and what deleting it would credit, from a dry run',
  async run(ctx) {
    const id = parseId(ctx.args[0], 'offer_id');
    if (ctx.dryRun) {
      const check = await ctx.client.offers.delete(id, { dryRun: true });
      ctx.result(check, () => [dryRunLine(), ...refundLines(check as Data)]);
      return;
    }
    if (ctx.mustConfirm) {
      const offer = await ctx.client.offers.get(id);
      const check = (await ctx.client.offers.delete(id, { dryRun: true })) as Data;
      await ctx.confirm(
        [
          `This deletes Live Offer ${id}: ${quoted(offer.title)} (${offer.offer_status}).`,
          ...refundLines(check),
          'This cannot be undone.',
        ],
        'Delete this Offer?',
      );
    }
    const data = await ctx.client.offers.delete(id);
    ctx.result(data, () => [data.message ?? `Offer ${id} deleted.`]);
  },
};

const offersAnalytics: Command = {
  path: 'offers analytics',
  args: '<offer_id>',
  summary: "An Offer's views and clicks, by day and by age group and gender.",
  options: intervalOption,
  async run(ctx) {
    const id = parseId(ctx.args[0], 'offer_id');
    const chosen = interval(ctx);
    const data = await ctx.client.offers.analytics(id, { interval: chosen });
    ctx.result(data, () => {
      const lines = [
        `Offer ${id} (${data.status}): ${plural(data.metrics?.views, 'view')} and ${plural(data.metrics?.clicks, 'click')} ${period(chosen)}.`,
      ];
      const days = data.by_day ?? [];
      if (days.length > 0) {
        lines.push(`By day (${data.time_zone}):`);
        for (const day of days) {
          lines.push(`  ${day.date}  ${plural(day.views, 'view')}, ${plural(day.clicks, 'click')}`);
        }
      }
      for (const [label, split] of [
        ['Views', data.demographics?.views],
        ['Clicks', data.demographics?.clicks],
      ] as const) {
        if (!split) continue;
        const genders = (split.by_gender ?? []).map((g) => `${g.gender} ${g.count}`).join(', ');
        lines.push(`${label} by gender: ${genders || 'none shown'}`);
        const groups = (split.groups ?? []).filter((g) => !g.hidden && (g.count ?? 0) > 0);
        if (groups.length > 0) {
          lines.push(
            `${label} by age: ` +
              groups.map((g) => `${g.gender} ${g.age_group}: ${g.count}`).join(', '),
          );
        }
        if (split.has_hidden_groups) {
          lines.push(
            `  Some small groups of ${label.toLowerCase()} are hidden to protect members.`,
          );
        }
      }
      lines.push('Agilis does not know whether a click led to a sale, a booking or a visit.');
      return lines;
    });
  },
};

const eventsList: Command = {
  path: 'events list',
  summary: 'List your Events.',
  options: {
    status: {
      type: 'string',
      value: '<status>',
      description: 'upcoming, scheduled, rescheduled, cancelled or ended.',
    },
    ...listOptions,
  },
  async run(ctx) {
    const status = str(ctx, 'status');
    const data = await ctx.client.events.list({
      limit: limit(ctx),
      cursor: str(ctx, 'cursor'),
      event_status:
        status === undefined ? undefined : parseChoice(status, '--status', EVENT_STATUSES),
      created_after: str(ctx, 'created-after'),
      created_before: str(ctx, 'created-before'),
    });
    ctx.result(data, () => {
      const rows = (data.data ?? []).map(
        (e) => `${e.event_id}  ${e.event_status}  ${e.starts_at}  ${e.city}  ${quoted(e.title)}`,
      );
      return [...(rows.length ? rows : ['No Events.']), ...more(data)];
    });
  },
};

const eventsGet: Command = {
  path: 'events get',
  args: '<event_id>',
  summary: 'Show one Event.',
  async run(ctx) {
    const id = parseId(ctx.args[0], 'event_id');
    const e = await ctx.client.events.get(id);
    ctx.result(e, () => [
      `Event ${e.event_id}: ${quoted(e.title)}`,
      `Status: ${e.event_status}`,
      `Category: ${e.category?.category_name ?? 'not given'}`,
      `When: ${e.starts_at} to ${e.ends_at}`,
      `Where: ${e.venue_name}, ${e.address}, ${e.city} ${e.country_code}`,
      `Booking page: ${e.url}`,
    ]);
  },
};

const eventsPreview: Command = {
  path: 'events preview',
  summary: 'Check an Event before publishing: the category, the fee and the image. Free.',
  options: eventOptions,
  notes: [
    'Nothing is published or charged. Open the image preview link to check the framing,',
    'then publish with --preview-token to use exactly that image.',
  ],
  async run(ctx) {
    const data = await ctx.client.events.preview(eventFields(ctx, false) as PreviewEventParams);
    ctx.result(data, () => {
      const lines = [
        `Category: ${data.category?.category_name ?? 'not given'}`,
        `Listing fee: ${money(data.listing_fee, data.currency)}`,
        `Balance: ${money(data.balance, data.currency)}, after publishing: ${money(data.balance_after, data.currency)}`,
      ];
      if (data.balance_sufficient === false) {
        lines.push('Your balance is too low to publish it.');
        if (!ctx.live) lines.push(TEST_FUNDS_HINT);
      }
      if (data.image) {
        lines.push(`Image preview: ${data.image.preview_url}`);
        lines.push(`Image size: ${data.image.width} x ${data.image.height}`);
        lines.push(`Preview token: ${data.image.preview_token} (until ${data.image.expires_at})`);
      }
      return lines;
    });
  },
};

function eventCheckLines(check: Data): string[] {
  const lines = [`Listing fee: ${money(check.listing_fee, check.currency)}`];
  if (check.amount_to_charge !== undefined) {
    lines.push(`Charged now: ${money(check.amount_to_charge, check.currency)}`);
  }
  if (check.balance_after !== undefined) {
    lines.push(`Balance after: ${money(check.balance_after, check.currency)}`);
  }
  return lines;
}

const eventsPublish: Command = {
  path: 'events publish',
  summary: 'Publish an Event. With a Live key it is real and paid, and not refundable.',
  options: {
    ...eventOptions,
    'idempotency-key': {
      type: 'string',
      value: '<key>',
      description: 'Your own key, to make the command safe to repeat.',
    },
  },
  notes: ['Give --image, --preview-token or --source-event.'],
  dryRun: { kind: 'api' },
  confirms: 'the listing fee and the balance after, from a dry run',
  async run(ctx) {
    const params = { ...eventFields(ctx, true), payment_method: 'B' } as PublishEventParams;
    if (!params.image && !params.preview_token && params.source_event_id === undefined) {
      throw new UsageError('Give --image, --preview-token or --source-event.');
    }
    if (ctx.dryRun) {
      const check = await ctx.client.events.publish(params, { dryRun: true });
      ctx.result(check, () => [dryRunLine(), ...eventCheckLines(check as Data)]);
      return;
    }
    if (ctx.mustConfirm) {
      const check = (await ctx.client.events.publish(params, { dryRun: true })) as Data;
      await ctx.confirm(
        [
          'This publishes a Live Event. Members will see it, and the fee is not refundable.',
          ...eventCheckLines(check),
        ],
        'Publish this Event?',
      );
    }
    const data = await ctx.client.events.publish(params, {
      idempotencyKey: str(ctx, 'idempotency-key'),
    });
    ctx.result(data, () => [
      `Published Event ${data.event_id}: ${data.status}`,
      `Category: ${data.category?.category_name ?? 'not given'}`,
      `Charged: ${money(data.amount_charged, data.currency)}`,
    ]);
  },
};

const eventsReschedule: Command = {
  path: 'events reschedule',
  args: '<event_id>',
  summary: 'Move an Event to new dates.',
  options: {
    start: {
      type: 'string',
      value: '<time>',
      required: true,
      description: 'New start, ISO 8601 UTC.',
    },
    end: { type: 'string', value: '<time>', required: true, description: 'New end, ISO 8601 UTC.' },
  },
  dryRun: { kind: 'none', reason: 'The API has no dry run for rescheduling an Event.' },
  async run(ctx) {
    const id = parseId(ctx.args[0], 'event_id');
    const data = await ctx.client.events.reschedule(id, {
      starts_at: req(ctx, 'start'),
      ends_at: req(ctx, 'end'),
    });
    ctx.result(data, () => [
      data.message ?? `Event ${id} rescheduled.`,
      `Now: ${data.starts_at} to ${data.ends_at}`,
    ]);
  },
};

async function eventDescription(ctx: Context, id: number, verb: string): Promise<string> {
  const event = await ctx.client.events.get(id);
  return `This ${verb} Live Event ${id}: ${quoted(event.title)} on ${event.starts_at} (${event.event_status}).`;
}

const eventsCancel: Command = {
  path: 'events cancel',
  args: '<event_id>',
  summary: 'Cancel an Event: members see it as cancelled. This cannot be undone.',
  dryRun: { kind: 'api' },
  confirms: 'the Event, after a dry run checks it can be cancelled',
  async run(ctx) {
    const id = parseId(ctx.args[0], 'event_id');
    if (ctx.dryRun) {
      const check = await ctx.client.events.cancel(id, { dryRun: true });
      ctx.result(check, () => [dryRunLine(), check.message ?? 'It can be cancelled.']);
      return;
    }
    if (ctx.mustConfirm) {
      const description = await eventDescription(ctx, id, 'cancels');
      await ctx.client.events.cancel(id, { dryRun: true });
      await ctx.confirm(
        [description, 'The listing fee is not refunded. This cannot be undone.'],
        'Cancel this Event?',
      );
    }
    const data = await ctx.client.events.cancel(id);
    ctx.result(data, () => [data.message ?? `Event ${id} cancelled.`]);
  },
};

const eventsDelete: Command = {
  path: 'events delete',
  args: '<event_id>',
  summary: 'Delete an Event. This cannot be undone.',
  dryRun: { kind: 'api' },
  confirms: 'the Event, after a dry run checks it can be deleted',
  async run(ctx) {
    const id = parseId(ctx.args[0], 'event_id');
    if (ctx.dryRun) {
      const check = await ctx.client.events.delete(id, { dryRun: true });
      ctx.result(check, () => [dryRunLine(), check.message ?? 'It can be deleted.']);
      return;
    }
    if (ctx.mustConfirm) {
      const description = await eventDescription(ctx, id, 'deletes');
      await ctx.client.events.delete(id, { dryRun: true });
      await ctx.confirm([description, 'This cannot be undone.'], 'Delete this Event?');
    }
    const data = await ctx.client.events.delete(id);
    ctx.result(data, () => [data.message ?? `Event ${id} deleted.`]);
  },
};

const eventsAnalytics: Command = {
  path: 'events analytics',
  args: '<event_id>',
  summary: "An Event's clicks, attendees and invitations.",
  options: intervalOption,
  async run(ctx) {
    const id = parseId(ctx.args[0], 'event_id');
    const chosen = interval(ctx);
    const data = await ctx.client.events.analytics(id, { interval: chosen });
    ctx.result(data, () => [
      `Event ${id} (${data.status}): ${plural(data.metrics?.clicks, 'click')} ${period(chosen)}.`,
      `Members who said they are going: ${data.metrics?.attendees ?? 0}`,
      `Invitations sent: ${data.metrics?.invites_sent ?? 0}, accepted: ${data.metrics?.invites_accepted ?? 0}`,
      ...(data.as_of ? [`As of ${data.as_of}.`] : []),
    ]);
  },
};

const webhooksList: Command = {
  path: 'webhooks list',
  summary: 'List your webhook endpoints.',
  async run(ctx) {
    const data = await ctx.client.webhookEndpoints.list();
    ctx.result(data, () => {
      const rows = (data.data ?? []).map(
        (w) => `${w.id}  ${w.status}  ${w.url}  ${(w.enabled_events ?? []).join(',')}`,
      );
      return rows.length ? rows : ['No webhook endpoints.'];
    });
  },
};

const webhooksTest: Command = {
  path: 'webhooks test',
  args: '<endpoint_id>',
  summary: 'Send a test event to one of your webhook endpoints.',
  options: {
    type: {
      type: 'string',
      value: '<type>',
      description: 'The event type to send, for example offer.started (default offer.created).',
    },
  },
  dryRun: {
    kind: 'none',
    reason: 'The API has no dry run for sending a test webhook. A test event changes nothing.',
  },
  async run(ctx) {
    const endpoint = requireValue(ctx.args[0], 'The endpoint_id');
    const type = str(ctx, 'type');
    const data = await ctx.client.webhookEndpoints.sendTest(
      endpoint,
      type === undefined ? {} : { type: parseChoice(type, '--type', WEBHOOK_TYPES) },
    );
    ctx.result(data, () => [
      `Sent test ${data.type} as ${data.webhook_event_id}.`,
      `Delivery: ${data.delivery?.status ?? 'not given'}` +
        (data.delivery?.last_http_status ? ` (HTTP ${data.delivery.last_http_status})` : ''),
      ...(data.delivery?.last_error ? [`Error: ${data.delivery.last_error}`] : []),
    ]);
  },
};

/** What the SDK's resources share: one request core with the key, address, retries and errors. */
interface RequestCore {
  request<T>(spec: { method: 'POST'; path: string }): Promise<T>;
}

/**
 * Sends a request the installed @agilisdating/ads has no method for yet, through the same
 * request core its own methods use, so the key, address, retries and errors are the same.
 */
function requestCore(client: Agilis): RequestCore {
  const core = (client.categories as unknown as { core?: RequestCore }).core;
  if (!core || typeof core.request !== 'function') {
    throw new Error('This version of @agilisdating/ads cannot send this request.');
  }
  return core;
}

const balanceAddTestFunds: Command = {
  path: 'balance add-test-funds',
  summary: 'Add free test funds to your Test balance. Needs a Test key; nothing is charged.',
  notes: [
    "Adds a fixed amount in your organisation's billing currency to the Test balance of the",
    'person who owns the API key. Nothing is charged and a Live balance never changes.',
    'With a Live key the API refuses it: Live balances are topped up in the Ad Portal.',
  ],
  dryRun: {
    kind: 'none',
    reason: 'The API has no dry run for adding test funds. Test funds are free.',
  },
  async run(ctx) {
    const data = await requestCore(ctx.client).request<Data>({
      method: 'POST',
      path: '/balance/test-funds',
    });
    ctx.result(data, () => [
      `Added ${money(data.amount_added, data.currency)} of test funds. Nothing was charged.`,
      `Test balance: ${money(data.balance, data.currency)}`,
      ...(data.organisation_balance !== undefined && data.organisation_balance !== null
        ? [`Organisation Test balance: ${money(data.organisation_balance, data.currency)}`]
        : []),
    ]);
  },
};

export const COMMANDS: Command[] = [
  categories,
  interests,
  offersList,
  offersGet,
  offersPrice,
  offersCreate,
  offersPause,
  offersResume,
  offersDelete,
  offersAnalytics,
  eventsList,
  eventsGet,
  eventsPreview,
  eventsPublish,
  eventsReschedule,
  eventsCancel,
  eventsDelete,
  eventsAnalytics,
  webhooksList,
  webhooksTest,
  balanceAddTestFunds,
];
