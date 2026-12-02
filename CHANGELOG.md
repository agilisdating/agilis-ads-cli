# Changelog

## 0.2.0 (2 December 2026)

### Added

- Added: add test funds to your Test balance (POST /balance/test-funds), with the new `balance add-test-funds` command. Test mode only: nothing is charged, and with a Live key the API refuses it. When `events preview` says a Test balance is too low, it now points to this command.

### Changed

- Needs `@agilisdating/ads` 0.3.0 or later: `balance add-test-funds` uses its `balance.addTestFunds()` method.

## 0.1.0 (30 November 2026)

### Added

- First release of `agilis-ads`, the command-line tool for the Agilis Advertising API, built on `@agilisdating/ads` 0.2.
- Commands: `categories`, `interests`; `offers list`, `get`, `price`, `create`, `pause`, `resume`, `delete` and `analytics`; `events list`, `get`, `preview`, `publish`, `reschedule`, `cancel`, `delete` and `analytics`; `webhooks list` and `test`.
- The API key is read from `AGILIS_API_KEY` or `--api-key`, and is never written to disk, logged or printed. The first line of every command is the key's mode, `Mode: TEST` or `Mode: LIVE`.
- With a Live key, `offers create`, `events publish`, `offers delete`, `events cancel` and `events delete` show the price or what will be deleted and ask for `y`. `--yes` skips the question.
- `--dry-run` uses the API's own dry run on `offers create`, `events publish`, `offers delete`, `events cancel` and `events delete`. The commands that have no API dry run say so and send nothing.
- `--json` prints the raw API response. Errors print the API's message and return code. Exit codes: 1 for an API error, 2 for a mistake in the command line, 3 for a Live change that was not confirmed.
