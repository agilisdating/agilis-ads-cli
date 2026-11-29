// Parsing of option values. Every problem is a UsageError: exit code 2, nothing sent.

/** A mistake in the command line. Nothing was sent to the API. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export function requireValue(value: string | undefined, flag: string): string {
  if (value === undefined || value === '') throw new UsageError(`${flag} is required.`);
  return value;
}

export function parseId(value: string | undefined, name: string): number {
  if (value === undefined) throw new UsageError(`Give the ${name}.`);
  if (!/^\d+$/.test(value)) throw new UsageError(`The ${name} must be a whole number.`);
  return Number(value);
}

export function parseInteger(value: string, flag: string): number {
  if (!/^-?\d+$/.test(value)) throw new UsageError(`${flag} must be a whole number.`);
  return Number(value);
}

export function parseNumber(value: string, flag: string): number {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number)) {
    throw new UsageError(`${flag} must be a number.`);
  }
  return number;
}

/** "51.5074,-0.1278" to [51.5074, -0.1278]: latitude first, then longitude. */
export function parseLocation(value: string, flag = '--location'): [number, number] {
  const parts = value.split(',').map((part) => part.trim());
  if (parts.length !== 2) {
    throw new UsageError(`${flag} must be latitude,longitude, for example 51.5074,-0.1278.`);
  }
  const [lat, lng] = parts.map((part) => parseNumber(part, flag)) as [number, number];
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new UsageError(`${flag} must be latitude,longitude, for example 51.5074,-0.1278.`);
  }
  return [lat, lng];
}

/** Repeated flags and comma-separated lists, flattened: --gender Male --gender Female,All. */
export function parseList(values: string[] | undefined): string[] | undefined {
  if (values === undefined) return undefined;
  const items = values
    .flatMap((value) => value.split(','))
    .map((item) => item.trim())
    .filter((item) => item !== '');
  return items.length > 0 ? items : undefined;
}

export function parseIdList(values: string[] | undefined, flag: string): number[] | undefined {
  return parseList(values)?.map((item) => parseInteger(item, flag));
}

/** "x,y,w" to a crop. */
export function parseCrop(value: string): { x: number; y: number; w: number } {
  const parts = value.split(',').map((part) => part.trim());
  if (parts.length !== 3) throw new UsageError('--crop must be x,y,w, for example 0,40,1280.');
  const [x, y, w] = parts.map((part) => parseInteger(part, '--crop')) as [number, number, number];
  return { x, y, w };
}

export function parseChoice<T extends string>(
  value: string,
  flag: string,
  choices: readonly T[],
): T {
  if (!(choices as readonly string[]).includes(value)) {
    throw new UsageError(`${flag} must be one of: ${choices.join(', ')}.`);
  }
  return value as T;
}
