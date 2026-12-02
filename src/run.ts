import { parseArgs } from 'node:util';
import { Agilis, AgilisError, type Fetch } from '@agilisdating/ads';
import {
  COMMANDS,
  type Command,
  type Context,
  type OptionSpec,
  type OptionValue,
} from './commands.js';
import { UsageError } from './values.js';
import { VERSION } from './version.js';

/** Exit codes. */
export const EXIT = {
  ok: 0,
  /** The API refused the request, or there was no response. */
  apiError: 1,
  /** A mistake in the command line, or no API key. Nothing was sent. */
  usage: 2,
  /** A Live change was not confirmed. Nothing was changed. */
  notConfirmed: 3,
} as const;

export interface Io {
  env: Record<string, string | undefined>;
  stdout(text: string): void;
  stderr(text: string): void;
  /** Asks a question and returns the answer, or null when there is no one to answer. */
  ask(question: string): Promise<string | null>;
  /** For tests: the fetch the client uses. */
  fetch?: Fetch;
}

class NotConfirmed extends Error {}

const GLOBAL_OPTIONS: Record<string, OptionSpec> = {
  'api-key': {
    type: 'string',
    value: '<key>',
    description: 'Your API key. Default: the AGILIS_API_KEY environment variable.',
  },
  json: { type: 'boolean', description: 'Print the raw API response as JSON.' },
  yes: { type: 'boolean', description: 'Skip the Live confirmation.' },
  help: { type: 'boolean', description: 'Show help.' },
};

const HIDDEN_OPTIONS: Record<string, OptionSpec> = {
  'base-url': { type: 'string', description: 'The API address. Default: the SDK default.' },
};

const GROUPS: Record<string, string> = {
  offers: 'Price, create and manage Offers.',
  events: 'Preview, publish and manage Events.',
  webhooks: 'List webhook endpoints and send test events.',
  balance: 'Add free test funds to your Test balance.',
};

function optionLines(options: Record<string, OptionSpec>): string[] {
  const entries = Object.entries(options).map(([name, spec]) => {
    const flag = `--${name}${spec.value ? ` ${spec.value}` : ''}`;
    const required = spec.required ? ' Required.' : '';
    return [flag, spec.description + required] as const;
  });
  const width = Math.max(...entries.map(([flag]) => flag.length));
  return entries.map(([flag, text]) => `  ${flag.padEnd(width)}  ${text}`);
}

function allOptions(command: Command): Record<string, OptionSpec> {
  const options: Record<string, OptionSpec> = { ...(command.options ?? {}) };
  if (command.dryRun) {
    options['dry-run'] = {
      type: 'boolean',
      description:
        command.dryRun.kind === 'api'
          ? "Check with the API's own dry run: nothing is created, changed or charged."
          : `Not available: ${command.dryRun.reason}`,
    };
  }
  return options;
}

export function commandHelp(command: Command): string {
  const lines = [
    `Usage: agilis-ads ${command.path}${command.args ? ` ${command.args}` : ''} [options]`,
    '',
    command.summary,
  ];
  if (command.notes) lines.push('', ...command.notes);
  if (command.dryRun?.kind === 'none') lines.push('', `No dry run: ${command.dryRun.reason}`);
  if (command.confirms) {
    lines.push(
      '',
      `With a Live key it asks you to type y first, showing ${command.confirms}.`,
      'Use --yes to skip that, or --dry-run to only check.',
    );
  }
  const options = allOptions(command);
  if (Object.keys(options).length > 0) lines.push('', 'Options:', ...optionLines(options));
  lines.push('', 'Global options:', ...optionLines(GLOBAL_OPTIONS));
  return lines.join('\n');
}

function groupHelp(group: string): string {
  const commands = COMMANDS.filter((c) => c.path.startsWith(`${group} `));
  const width = Math.max(...commands.map((c) => c.path.length));
  return [
    `Usage: agilis-ads ${group} <command> [options]`,
    '',
    GROUPS[group],
    '',
    'Commands:',
    ...commands.map((c) => `  ${c.path.padEnd(width)}  ${c.summary}`),
    '',
    `Run agilis-ads ${group} <command> --help for its options.`,
  ].join('\n');
}

export function mainHelp(): string {
  const width = Math.max(...COMMANDS.map((c) => c.path.length));
  return [
    `agilis-ads ${VERSION}: the command-line tool for the Agilis Advertising API.`,
    '',
    'Usage: agilis-ads <command> [options]',
    '',
    'Commands:',
    ...COMMANDS.map((c) => `  ${c.path.padEnd(width)}  ${c.summary}`),
    '',
    'Global options:',
    ...optionLines(GLOBAL_OPTIONS),
    '  --version  Show the version.',
    '',
    'Your API key decides the mode. A Test key (pk_test_) changes nothing members see and',
    'charges nothing. A Live key (pk_live_) makes real, paid changes.',
    '',
    'Run agilis-ads <command> --help for the options of a command.',
  ].join('\n');
}

function findCommand(argv: string[]): { command?: Command; group?: string; rest: string[] } {
  const [first, second] = argv;
  if (first === undefined) return { rest: [] };
  const single = COMMANDS.find((c) => c.path === first);
  if (single) return { command: single, rest: argv.slice(1) };
  if (first in GROUPS) {
    const command = COMMANDS.find((c) => c.path === `${first} ${second}`);
    if (command) return { command, rest: argv.slice(2) };
    return { group: first, rest: argv.slice(1) };
  }
  return { rest: argv };
}

function parseOptions(command: Command, rest: string[]) {
  const specs = { ...allOptions(command), ...GLOBAL_OPTIONS, ...HIDDEN_OPTIONS };
  const options = Object.fromEntries(
    Object.entries(specs).map(([name, spec]) => [
      name,
      { type: spec.type, ...(spec.multiple ? { multiple: true } : {}) },
    ]),
  );
  try {
    return parseArgs({ args: rest, options, allowPositionals: true, strict: true });
  } catch (error) {
    // Node's message names the option, never its value.
    const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
    throw new UsageError(message ?? 'Invalid options.');
  }
}

/** Runs one command line and returns the exit code. */
export async function run(argv: string[], io: Io): Promise<number> {
  let secret: string | undefined;
  // Every byte written goes through here, so the key can never be printed.
  const scrub = (text: string) => (secret ? text.split(secret).join('[hidden]') : text);
  const out = (text: string) => io.stdout(scrub(text) + '\n');
  const err = (text: string) => io.stderr(scrub(text) + '\n');
  let json = false;

  try {
    if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-v')) {
      out(VERSION);
      return EXIT.ok;
    }
    const { command, group, rest } = findCommand(argv);
    if (!command) {
      if (group) {
        const wantsHelp = rest.length === 0 || rest.includes('--help') || rest.includes('-h');
        if (wantsHelp) {
          (rest.length === 0 ? err : out)(groupHelp(group));
          return rest.length === 0 ? EXIT.usage : EXIT.ok;
        }
        throw new UsageError(
          `Unknown command: ${group} ${rest[0]}. Run agilis-ads ${group} --help.`,
        );
      }
      if (argv.length === 0) {
        err(mainHelp());
        return EXIT.usage;
      }
      if (argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
        out(mainHelp());
        return EXIT.ok;
      }
      throw new UsageError(`Unknown command: ${argv[0]}. Run agilis-ads --help.`);
    }

    if (rest.includes('--help') || rest.includes('-h')) {
      out(commandHelp(command));
      return EXIT.ok;
    }

    const { values, positionals } = parseOptions(command, rest);
    const opts = values as Record<string, OptionValue>;
    json = opts.json === true;
    const dryRun = opts['dry-run'] === true;
    const apiKey =
      typeof opts['api-key'] === 'string' ? opts['api-key'] : io.env.AGILIS_API_KEY || undefined;
    if (!apiKey) {
      throw new UsageError('No API key: set AGILIS_API_KEY or pass --api-key.');
    }
    secret = apiKey;
    if (!apiKey.startsWith('pk_test_') && !apiKey.startsWith('pk_live_')) {
      throw new UsageError('The API key must start with pk_test_ or pk_live_.');
    }
    const baseURL =
      typeof opts['base-url'] === 'string' ? opts['base-url'] : io.env.AGILIS_BASE_URL || undefined;
    const client = new Agilis({ apiKey, baseURL, ...(io.fetch ? { fetch: io.fetch } : {}) });
    const live = client.mode === 'live';

    // The first line of every command. With --json it goes to stderr, so stdout stays JSON.
    (json ? err : out)(`Mode: ${client.mode.toUpperCase()}`);

    if (dryRun && command.dryRun?.kind === 'none') {
      throw new UsageError(`${command.dryRun.reason} Nothing was sent.`);
    }
    const extra = positionals.slice(command.args ? command.args.split(' ').length : 0);
    if (extra.length > 0) throw new UsageError(`Unexpected argument: ${extra[0]}`);

    const ctx: Context = {
      client,
      args: positionals,
      opts,
      dryRun,
      live,
      mustConfirm: live && !dryRun && opts.yes !== true,
      async confirm(lines, question) {
        for (const line of lines) err(line);
        const answer = await io.ask(scrub(`${question} Type y to continue: `));
        const yes = answer !== null && ['y', 'yes'].includes(answer.trim().toLowerCase());
        if (!yes) throw new NotConfirmed();
      },
      result(data, lines) {
        if (json) out(JSON.stringify(data, null, 2));
        else for (const line of lines()) out(line);
      },
    };
    await command.run(ctx);
    return EXIT.ok;
  } catch (error) {
    if (error instanceof NotConfirmed) {
      err('Not confirmed: nothing was changed.');
      return EXIT.notConfirmed;
    }
    if (error instanceof UsageError) {
      err(`Error: ${error.message}`);
      return EXIT.usage;
    }
    if (error instanceof AgilisError) {
      const details = [
        error.returnCode ? `return code ${error.returnCode}` : undefined,
        error.status !== undefined ? `HTTP ${error.status}` : undefined,
      ].filter(Boolean);
      err(`Error: ${error.message}${details.length ? ` (${details.join(', ')})` : ''}`);
      if (json && error.body !== undefined) out(JSON.stringify(error.body, null, 2));
      return EXIT.apiError;
    }
    err(`Error: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT.apiError;
  }
}
