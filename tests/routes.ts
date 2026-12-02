import type { Call, Reply, Routes } from './helpers.js';

const offer = {
  offer_id: 45,
  title: 'Two for one coffee',
  category: 'Food and drink',
  offer_status: 'Active',
  status: 'enabled',
  start_datetime: '2027-07-10T08:00:00Z',
  expiry_datetime: '2027-07-12T20:30:00Z',
  latitude: 51.5074,
  longitude: -0.1278,
  radius: 10,
  url: 'https://example.com/offer',
};

const event = {
  event_id: 3104,
  title: 'Salsa for beginners',
  event_status: 'scheduled',
  category: { category_id: 9, category_name: 'Classes & workshops' },
  starts_at: '2027-10-16T18:30:00Z',
  ends_at: '2027-10-16T21:30:00Z',
  venue_name: 'Bar Salsa',
  address: '1 Test Street',
  city: 'London',
  country_code: 'GB',
  url: 'https://example.com/book',
};

function dry(call: Call): boolean {
  return call.query.get('dry_run') === 'true';
}

/** Canned answers for every operation the CLI calls, shaped like the API's documented ones. */
export const routes: Routes = {
  'GET /categories': {
    body: { return_code: 'S1', categories: [{ category_id: 1, category_name: 'Retail' }] },
  },
  'GET /interests': {
    body: { return_code: 'S1', interests: [{ interest_id: 3, interest_name: 'Cooking' }] },
  },
  'GET /offers': {
    body: {
      data: [offer],
      pagination: { limit: 20, count: 1, has_more: true, next_cursor: 'cur_2' },
    },
  },
  'GET /offers/45': { body: offer },
  'POST /offers/price-estimate': {
    body: {
      return_code: 'S1',
      price_estimate: 1200,
      ad_units: 1200,
      matching_users: 840,
      estimated_cost: 1.2,
      currency: 'GBP',
    },
  },
  'POST /offers': (call): Reply =>
    dry(call)
      ? {
          body: {
            return_code: 'S1',
            dry_run: true,
            price: 1.2,
            matching_members: 840,
            balance_after: 48.8,
            currency: 'GBP',
          },
        }
      : {
          body: { return_code: 'S1', offer_id: 46, status: 'Scheduled', currency: 'GBP' },
        },
  'POST /offers/45/pause': { body: { return_code: 'S1', message: 'Offer paused.' } },
  'POST /offers/45/resume': { body: { return_code: 'S1', message: 'Offer resumed.' } },
  'DELETE /offers/45': (call): Reply =>
    dry(call)
      ? {
          body: {
            return_code: 'S1',
            dry_run: true,
            message: 'The offer can be deleted.',
            refund: 0.4,
            currency: 'GBP',
          },
        }
      : { body: { return_code: 'S1', message: 'Offer has been deleted.' } },
  'GET /offers/45/analytics': {
    body: {
      offer_id: 45,
      interval: '30d',
      status: 'Active',
      metrics: { views: 120, clicks: 14 },
      time_zone: 'Europe/London',
      by_day: [{ date: '2027-07-10', views: 120, clicks: 14 }],
      demographics: {
        min_group_size: 5,
        views: {
          total: 100,
          has_hidden_groups: false,
          by_gender: [
            { gender: 'Female', count: 60 },
            { gender: 'Male', count: 40 },
          ],
          groups: [
            { age_group: '25-34', gender: 'Female', count: 60, hidden: false },
            { age_group: '25-34', gender: 'Male', count: 40, hidden: false },
          ],
        },
        clicks: {
          total: 9,
          has_hidden_groups: true,
          by_gender: [{ gender: 'Female', count: 9 }],
          groups: [
            { age_group: '25-34', gender: 'Female', count: 9, hidden: false },
            { age_group: '25-34', gender: 'Male', count: null, hidden: true },
          ],
        },
      },
    },
  },
  'GET /events': {
    body: {
      data: [event],
      pagination: { limit: 20, count: 1, has_more: false, next_cursor: null },
    },
  },
  'GET /events/3104': { body: event },
  'POST /events/preview': {
    body: {
      return_code: 'S1',
      category: { category_id: 9, category_name: 'Classes & workshops' },
      listing_fee: 10,
      currency: 'GBP',
      balance: 50,
      balance_after: 40,
      balance_sufficient: true,
      image: {
        preview_url: 'https://example.com/preview.jpg',
        width: 1280,
        height: 720,
        preview_token: 'pt_1',
        expires_at: '2027-01-01T00:00:00Z',
      },
    },
  },
  'POST /events': (call): Reply =>
    dry(call)
      ? {
          body: {
            return_code: 'S1',
            dry_run: true,
            listing_fee: 10,
            amount_to_charge: 10,
            balance_after: 40,
            currency: 'GBP',
          },
        }
      : {
          body: {
            return_code: 'S1',
            event_id: 3105,
            status: 'Scheduled',
            amount_charged: 10,
            currency: 'GBP',
            category: { category_id: 9, category_name: 'Classes & workshops' },
          },
        },
  'POST /events/3104/reschedule': {
    body: {
      return_code: 'S1',
      message: 'Event rescheduled.',
      event_id: 3104,
      status: 'rescheduled',
      starts_at: '2027-10-23T18:30:00Z',
      ends_at: '2027-10-23T21:30:00Z',
    },
  },
  'POST /events/3104/cancel': (call): Reply => ({
    body: dry(call)
      ? { return_code: 'S1', dry_run: true, message: 'The event can be cancelled.' }
      : { return_code: 'S1', message: 'Event cancelled.', event_id: 3104, status: 'cancelled' },
  }),
  'DELETE /events/3104': (call): Reply => ({
    body: dry(call)
      ? { return_code: 'S1', dry_run: true, message: 'The event can be deleted.' }
      : { return_code: 'S1', message: 'Event deleted.' },
  }),
  'GET /events/3104/analytics': {
    body: {
      event_id: 3104,
      interval: '30d',
      status: 'scheduled',
      metrics: { clicks: 31, attendees: '12', invites_sent: '5', invites_accepted: '2' },
      as_of: '2027-10-01T00:00:00Z',
    },
  },
  'GET /webhook-endpoints': {
    body: {
      return_code: 'S1',
      data: [
        {
          id: 'we_1',
          url: 'https://example.com/hooks',
          status: 'enabled',
          enabled_events: ['offer.started'],
        },
      ],
    },
  },
  'POST /webhook-endpoints/we_1/test': (call): Reply => ({
    body: {
      return_code: 'S1',
      webhook_event_id: 'evt_1',
      type: (call.body as { type?: string } | undefined)?.type ?? 'offer.created',
      test: true,
      delivery: { endpoint_id: 'we_1', status: 'delivered', attempts: 1, last_http_status: 200 },
    },
  }),
  'POST /balance/test-funds': {
    body: {
      return_code: 'S1',
      amount_added: 100,
      currency: 'GBP',
      balance: 2391.22,
      organisation_balance: 2391.22,
      message: 'Test funds added. Nothing was charged.',
    },
  },
};

export const OFFER_ARGS = [
  '--category',
  '1',
  '--title',
  'Two for one coffee',
  '--description',
  'Bring a friend this week.',
  '--push-title',
  'Coffee for two',
  '--push-message',
  'Two for one this week only.',
  '--url',
  'https://example.com/offer',
  '--location',
  '51.5074,-0.1278',
  '--radius',
  '10',
  '--start',
  '2027-07-10T08:00:00Z',
  '--end',
  '2027-07-12T20:30:00Z',
];

export const EVENT_ARGS = [
  '--title',
  'Salsa for beginners',
  '--description',
  'A friendly first class.',
  '--venue',
  'Bar Salsa',
  '--address',
  '1 Test Street',
  '--city',
  'London',
  '--country',
  'GB',
  '--location',
  '51.5133,-0.13',
  '--start',
  '2027-10-16T18:30:00Z',
  '--end',
  '2027-10-16T21:30:00Z',
  '--url',
  'https://example.com/book',
];
