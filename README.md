# Agilis Advertising API command-line tool

The official command-line tool for the Agilis Advertising API, by Agilis Dating Ltd. Approved businesses and agencies use it to price, create and manage local Offers and Events, read their results and test webhooks from a terminal or a script. The API gives no access to member profiles, messages or any information that identifies a member.

The command is `agilis-ads`. It is built on the official Node.js library, [`@agilisdating/ads`](https://github.com/agilisdating/agilis-ads-node).

- Source: https://github.com/agilisdating/agilis-ads-cli
- Developer hub: https://www.agilis.dating/business/developers
- SDKs: https://www.agilis.dating/business/developers/sdks
- MCP server for AI assistants: https://www.agilis.dating/business/developers/mcp
- API reference: https://www.agilis.dating/api-doc (examples and contract: https://github.com/agilisdating/agilis-ads-api)
- Change log: [CHANGELOG.md](CHANGELOG.md), and the API change log at https://www.agilis.dating/api-doc/changelog
- Licence: [MIT](LICENSE)
- Support: help@agilis.dating
- Status: https://status.agilis.dating

## Requirements

- Node.js 20 or later (tested on 20, 22 and 24), on Windows, macOS or Linux.
- An API key from the Ad Portal (**Manage API Keys**).

## Install

```sh
npm install --global @agilisdating/ads-cli
agilis-ads --help
```

Or run it without installing:

```sh
npx @agilisdating/ads-cli --help
```

## Quick start (Test mode)

Create a Test key in the Ad Portal (**Manage API Keys**, in Test mode) and put it in `AGILIS_API_KEY`. Test-mode Offers and Events are never shown to members and nothing is charged.

```sh
export AGILIS_API_KEY=pk_test_...        # PowerShell: $env:AGILIS_API_KEY = "pk_test_..."

agilis-ads categories
agilis-ads offers price --start 2027-07-10T08:00:00Z --end 2027-07-12T20:30:00Z \
  --location 51.5074,-0.1278 --radius 10
```

```text
Mode: TEST
Estimated cost: 1.2 GBP
Members it would reach: 840
Ad Units: 1200
```

The figures above are an example. The first line of every command is the mode of your key.

## Your API key

The key is read from the `AGILIS_API_KEY` environment variable, or from `--api-key`, which wins when both are set. It is sent to the API in a header and nowhere else: it is never written to disk, logged or printed, and if an API message ever repeated it, it would be shown as `[hidden]`.

Prefer the environment variable or a secrets manager to `--api-key`: a key typed on the command line can end up in your shell history. See [SECURITY.md](SECURITY.md) if a key has been exposed.

## Live mode

The key decides the mode. With a Live key (`pk_live_`) changes are real: members see your Offers and Events, and creating an Offer or publishing an Event is paid from the balance of the person who owns the API key. Every change is shown on the Ad Portal's API activity page.

With a Live key, every command that spends or deletes asks you to type `y` first, and shows what it will do:

| Command          | Shows before asking                                                           |
| ---------------- | ----------------------------------------------------------------------------- |
| `offers create`  | the price, the members it would reach and the balance after, from a dry run   |
| `events publish` | the listing fee, the amount charged now and the balance after, from a dry run |
| `offers delete`  | the Offer, and any Unused Time it would credit, from a dry run                |
| `events cancel`  | the Event, after a dry run checks it can be cancelled                         |
| `events delete`  | the Event, after a dry run checks it can be deleted                           |

Anything other than `y` or `yes`, or no answer at all, changes nothing (exit code 3). `--yes` skips the question, for scripts that have already checked. With a Test key nothing is asked, because nothing is real or charged.

For example (the wording of the middle lines comes from the API):

```text
$ agilis-ads offers delete 45
Mode: LIVE
This deletes Live Offer 45: "Two for one coffee" (Active).
The offer can be deleted.
Unused Time credited to your balance: 0.4 GBP
This cannot be undone.
Delete this Offer? Type y to continue:
```

## Dry runs

`--dry-run` uses the API's own dry run: the API checks the request and answers as it would, but nothing is created, changed or charged. It works on:

- `offers create`: the price, the members it would reach, and the balance after (or the card amount);
- `events publish`: the listing fee, the amount to charge and the balance after;
- `offers delete`: what deleting would do, including the Unused Time it would credit;
- `events cancel` and `events delete`: whether it can be done.

The API has no dry run for `offers pause`, `offers resume`, `events reschedule`, `webhooks test` or `balance add-test-funds`, so the command says so and sends nothing if you add `--dry-run`. `offers price` and `events preview` never change anything.

## Output and exit codes

Commands print plain lines. `--json` prints the raw API response instead, so you can pipe it to `jq` or another tool; with `--json` the `Mode:` line goes to standard error, so standard output is only JSON. Questions and warnings go to standard error too.

| Exit code | Meaning                                                         |
| --------- | --------------------------------------------------------------- |
| 0         | Done.                                                           |
| 1         | The API refused the request, or there was no response.          |
| 2         | A mistake in the command line, or no API key. Nothing was sent. |
| 3         | A Live change was not confirmed. Nothing was changed.           |

An API error prints the API's message, its return code and the HTTP status, for example:

```text
Error: Your balance is too low. (return code E3, HTTP 200)
```

Some refusals arrive as HTTP 200 with an `E` code, such as `E3` when the balance is too low. With `--json`, the API's error response is printed on standard output too.

## Commands

Every command takes `--help`, `--api-key`, `--json` and `--yes`. Times are ISO 8601 in UTC, for example `2027-07-10T08:00:00Z`. A location is `latitude,longitude`.

### Reference data

```sh
agilis-ads categories        # Offer categories and their ids
agilis-ads interests         # interests an Offer can target, and their ids
```

### Offers

```sh
agilis-ads offers list [--status active] [--limit 20] [--cursor <cursor>]
agilis-ads offers get 45
agilis-ads offers price --start <time> --end <time> --location 51.5074,-0.1278 --radius 10 \
  [--gender Female,Male] [--interests 3,7]
agilis-ads offers create --category 1 --title "Two for one coffee" \
  --description "Bring a friend this week." \
  --push-title "Coffee for two" --push-message "Two for one this week only." \
  --url https://example.com/offer --image ./offer.png \
  --location 51.5074,-0.1278 --radius 10 \
  --start 2027-07-10T08:00:00Z --end 2027-07-12T20:30:00Z [--dry-run]
agilis-ads offers pause 45
agilis-ads offers resume 45
agilis-ads offers delete 45 [--dry-run]
agilis-ads offers analytics 45 [--interval 30d]
```

`offers list` filters with `--status` (`awaiting_payment`, `active`, `paused` or `ended`), `--created-after` and `--created-before`; when there are more, it prints the `--cursor` for the next page.

`offers create` also takes `--terms`, `--advertised-name`, `--button` (`claim_offer`, `visit_website`, `install_app`, `book_now`, `get_directions` or `custom`) with `--button-text`, `--gender`, `--interests`, `--payment` (`B` from your balance, the default, or `E` for a card payment link by email) and `--idempotency-key`. Without `--idempotency-key` a new key is made for each run, and every retry of that run reuses it, so a retried request never creates a second Offer.

`offers analytics` shows the views and clicks for `24h`, `7d`, `30d` (the default), `60d`, `90d` or `all`, for each day, and by age group and gender. To protect members, small groups are hidden, and the command says when they are. Agilis does not know whether a click led to a sale, a booking or a visit.

### Events

```sh
agilis-ads events list [--status upcoming] [--limit 20] [--cursor <cursor>]
agilis-ads events get 3104
agilis-ads events preview --title "Salsa for beginners" --description "A friendly first class." \
  --venue "Casa Candela" --address "1 Test Street" --city London --country GB \
  --location 51.5133,-0.13 --start 2027-10-16T18:30:00Z --end 2027-10-16T21:30:00Z \
  --url https://example.com/book --image ./event.png
agilis-ads events publish <the same options> --preview-token <token> [--dry-run]
agilis-ads events reschedule 3104 --start 2027-10-23T18:30:00Z --end 2027-10-23T21:30:00Z
agilis-ads events cancel 3104 [--dry-run]
agilis-ads events delete 3104 [--dry-run]
agilis-ads events analytics 3104 [--interval 30d]
```

`events preview` is free: it shows the category the Event would get, the listing fee, your balance before and after, and a link to the framed image. Check the image, then publish with the `--preview-token` it prints to use exactly that image. `events publish` takes `--image`, `--preview-token` or `--source-event` (to reuse the image of one of your organisation's Events), with `--crop x,y,w` for a new image, and `--advertised-name`, `--price-min`, `--price-max`, `--currency` and `--idempotency-key`. A published listing is not refundable, even if you cancel it later.

`events list` filters with `--status` (`upcoming`, `scheduled`, `rescheduled`, `cancelled` or `ended`), `--created-after` and `--created-before`.

### Webhooks

```sh
agilis-ads webhooks list
agilis-ads webhooks test we_01JD2X4Q7N8P9R0S1T2V3W4X5Y [--type offer.started]
```

`webhooks test` sends a test event of the type you choose (default `offer.created`) to one of your endpoints and shows how it was delivered. To check the signature of the messages you receive, use `webhooks.constructEvent` in the [Node.js library](https://github.com/agilisdating/agilis-ads-node#webhooks) or another SDK.

### Balance

```sh
agilis-ads balance add-test-funds
```

```text
Mode: TEST
Added 100 GBP of test funds. Nothing was charged.
Test balance: 2391.22 GBP
Organisation Test balance: 2391.22 GBP
```

Test mode only: `balance add-test-funds` adds a fixed amount of free test funds, in your organisation's billing currency, to your own Test balance. Nothing is charged and a Live balance never changes; with a Live key the API refuses it (exit code 1), because Live balances are topped up in the Ad Portal.

### In scripts

```sh
# The ids of your active Offers
agilis-ads offers list --status active --json | jq '.data[].offer_id'

# Refuse to run with a Live key
agilis-ads categories --json 2>&1 >/dev/null | grep -q '^Mode: TEST$' || exit 1
```

## Other SDKs and the MCP server

The same API in other languages:

- Node.js and TypeScript: [agilis-ads-node](https://github.com/agilisdating/agilis-ads-node) (npm `@agilisdating/ads`)
- Python: [agilis-ads-python](https://github.com/agilisdating/agilis-ads-python) (PyPI `agilis-ads`)
- PHP: [agilis-ads-php](https://github.com/agilisdating/agilis-ads-php) (Packagist `agilisdating/agilis-ads`)
- .NET: [agilis-ads-dotnet](https://github.com/agilisdating/agilis-ads-dotnet) (NuGet `Agilis.Ads`)
- Java: [agilis-ads-java](https://github.com/agilisdating/agilis-ads-java) (Maven Central `dating.agilis:agilis-ads`)
- Go: [agilis-ads-go](https://github.com/agilisdating/agilis-ads-go) (`github.com/agilisdating/agilis-ads-go`)
- Ruby: [agilis-ads-ruby](https://github.com/agilisdating/agilis-ads-ruby) (RubyGems `agilis-ads`)

To work with your Offers and Events from Claude, ChatGPT or another AI assistant, connect the MCP server: https://www.agilis.dating/business/developers/mcp

## Development

```sh
npm ci
npm run lint
npm run typecheck
npm test                  # unit tests, no network
npm run build
npm run check:package
AGILIS_DEV_TEST_KEY=pk_test_... npm run test:integration   # Test mode only
```

The unit tests run every command against a mocked API. The integration tests run in CI only when the repository has an `AGILIS_DEV_TEST_KEY` secret; they read, and check with dry runs, and create nothing. They refuse a Live key.

## Security

See [SECURITY.md](SECURITY.md) to report a problem or if a key has been exposed.

## Licence

MIT. See [LICENSE](LICENSE).
