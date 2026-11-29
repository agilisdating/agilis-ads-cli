import { fileURLToPath } from 'node:url';
import { run, type Io } from '../src/run.js';

export const TEST_KEY = 'pk_test_unitSECRET0123456789';
export const LIVE_KEY = 'pk_live_unitSECRET9876543210';

export const OFFER_IMAGE = fileURLToPath(new URL('./fixtures/sample-offer.png', import.meta.url));
export const EVENT_IMAGE = fileURLToPath(new URL('./fixtures/sample-event.png', import.meta.url));

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  /** Parsed JSON, or the multipart fields (files as their file name). */
  body: unknown;
}

export interface Reply {
  status?: number;
  body: unknown;
}

/** Route key: "METHOD /path", for example "DELETE /offers/45". A function sees the call. */
export type Routes = Record<string, Reply | ((call: Call) => Reply)>;

function formFields(form: FormData): Record<string, string | string[]> {
  const fields: Record<string, string | string[]> = {};
  for (const [name, value] of form.entries()) {
    const text = typeof value === 'string' ? value : `file:${(value as File).name}`;
    const existing = fields[name];
    if (existing === undefined) fields[name] = text;
    else fields[name] = Array.isArray(existing) ? [...existing, text] : [existing, text];
  }
  return fields;
}

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout and stderr together, in order. */
  all: string;
  calls: Call[];
  questions: string[];
}

export interface CliOptions {
  key?: string | null;
  routes?: Routes;
  /** Answers to the confirmation questions, in order. null: no answer (end of input). */
  answers?: (string | null)[];
  env?: Record<string, string | undefined>;
  fetch?: Io['fetch'];
}

export async function cli(argv: string[], options: CliOptions = {}): Promise<CliResult> {
  const calls: Call[] = [];
  const questions: string[] = [];
  const answers = [...(options.answers ?? [])];
  let stdout = '';
  let stderr = '';
  let all = '';
  const routes = options.routes ?? {};

  const fetch: Io['fetch'] = async (input, init) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    let body: unknown;
    if (init.body instanceof FormData) body = formFields(init.body);
    else if (typeof init.body === 'string') body = JSON.parse(init.body);
    const call: Call = {
      method: init.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      headers,
      body,
    };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    if (route === undefined) {
      return new Response(JSON.stringify({ message: `No route for ${call.method} ${call.path}` }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    }
    const reply = typeof route === 'function' ? route(call) : route;
    return new Response(JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const key = options.key === undefined ? TEST_KEY : options.key;
  const code = await run(argv, {
    env: { ...(key === null ? {} : { AGILIS_API_KEY: key }), ...(options.env ?? {}) },
    stdout: (text) => {
      stdout += text;
      all += text;
    },
    stderr: (text) => {
      stderr += text;
      all += text;
    },
    ask: async (question) => {
      questions.push(question);
      all += question;
      return answers.length > 0 ? (answers.shift() ?? null) : null;
    },
    fetch: options.fetch ?? fetch,
  });
  return { code, stdout, stderr, all, calls, questions };
}

export function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}
