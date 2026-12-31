# Boards in the office

Open **Extensions** (the puzzle piece), pick **Add Pocket Gecko**, review the URLs and click **Approve and place**.
Move the pointer to preview the sign and its floor post. Click to place it or press Escape to cancel. Search for a token and add it. Use the up and down arrows to change the order. Click the board to see venue names, refresh, move it or uninstall it.
Your boards and approvals stay on this device, keyed by office and user. They do not move with your account.

Click a board to choose its size: small, normal or large. That is only for you, also for the boards of the office.

## One board for the team

Choose one unused courtyard corner per board from `square-nw`, `square-ne`, `square-sw` and `square-se`. The garden beds determine the post locations. Add this to `server/office.yaml` and restart the server.

```yaml
boards:
  - { source: pocket-gecko, place: square-nw, tokens: [spacecoin-2, creditcoin-2, ethereum, bitcoin] }
  - { source: world-clock, place: square-ne, tokens: [eastern, central, pacific, belgium, georgia, korea] }
```

`world-clock` comes with the app too and asks nothing from the internet. It takes up to eight of `eastern`, `central`,
`mountain`, `pacific`, `belgium`, `georgia` (the country), `korea` and `utc`, with summer time. Everybody can add up to four time zones of the whole world for themselves, and sees their own time if no
other clock shows it.

The server advertises up to four boards. Pocket Gecko, which comes with the app, is there at once; people can disable it. Boards from GitHub run code of others, so each person chooses **Review office board** and approves or skips it.
They can disable it locally. The source, location and item IDs come from the office.
Changing any of those creates a new approval. Use a new tag or commit for each update.
Keep secrets out of this configuration. Everyone in the office receives it.

### Reading Pocket Gecko

Each token has a chart for 24 hours and one for seven days, with the exchange (blue) and the DEX (orange) in
the same scale. The percentage above it is how the exchange price moved, below it are its lowest and highest
hourly price. On the right is the price on the exchange, and how far the DEX is from it.

Creditcoin, Bitcoin, Ethereum, Spacecoin and Bittensor use Kraken and a fixed pool each, listed in
[markets.ts](client/src/extensions/markets.ts). The pool's price is in its stablecoin. Any other token is
looked up at CoinGecko: Kraken, Coinbase or OKX (USDT), and the pool with the most trade in the last day.

When nobody trades, the last price holds. A line is missing if the market is younger than the chart or could
not be loaded. Kraken's price is new every minute, pools every three minutes, history every ten. When a source
fails, its last prices stay for up to 15 minutes. Public APIs can rate-limit clients.

## Publishing a GitHub board

Put `office.json` and `plugin.wasm` in the root of a public repository. Enter `owner/repo@tag` or
`owner/repo@commit` under Extensions or use it as the server's `source`. Review downloads those two files
from raw.githubusercontent.com. Office checks the module's SHA-256 against the manifest, then stores the
approved bytes and URL rules locally. A checksum from the same repository only checks consistency.
Choose a publisher you trust and pin a commit. Reinstall to update a personal board.

For a complete market board, copy both files from [the bundled example](client/src/extensions/).
The `market-board/1` host handles search, venue selection and drawing. The module exports
`change(f64 now, f64 then) -> f64` in percentage points. See [change.wat](client/src/extensions/change.wat).

### A plugin that draws itself

With `"api": "drawing/1"` the office gives a plugin a place to stand, and the plugin decides what is there. The world clock is one:
[clock.c](client/src/extensions/clock.c), built with `make clock`. Any language that makes WASM works.

The module imports one memory (32 pages, fixed) and exports two functions:

1. `place(size)` returns where the office can put that many bytes for it.
2. `draw(size)` reads them and returns where its drawing is: text that ends with a zero byte, up to 64 KB.

It is told one thing per line, with a tab between the values: `item`, id for each configured item, and `clock`, name, minute of the day,
date, and 1 if it is the time of this computer. It is asked again every minute.
It draws with one shape per line, up to 800. Numbers are meters from where it stands: x to the right, y up, z to the front.
Colors are like `#243b36`. Every shape begins with its center.

| Line | What it is |
| --- | --- |
| `box x y z width height depth color` | |
| `cylinder x y z radius length way color` | way 0 is up, 1 to the side, 2 to the front |
| `sphere x y z radius color` | |
| `disc x y z radius color` | flat, as are the next ones |
| `plate x y z width height corner color` | with round corners |
| `hand x y z turn from to thick color` | a line at an angle, like on a clock; turn 0.25 is three o'clock |
| `text x y z size side most color words` | side 0 begins at x, 1 has it in the middle, 2 ends there; most is the greatest width |
| `digits …` | the same, with letters of one width |
| `face y` | everything after it turns to whoever looks, around this height |

Shapes can be up to 9 to each side and 16 high. It cannot load pictures, run code in the app or ask the internet.

For a custom text board, start from [the test module](client/test/fixtures/board/board.wat).
Replace its example URL and length with your own endpoint returning a short JSON string.
Build with WABT and put the lowercase hash from these commands in the manifest.

```sh
wat2wasm board.wat -o plugin.wasm
shasum -a 256 plugin.wasm
```

```json
{
  "api": "board/1",
  "name": "Team banner",
  "sha256": "replace-with-64-hex-digits",
  "requests": ["https://example.org/office/*"]
}
```

The module imports only `office.memory` (32 pages, fixed). Office calls two exports in fresh workers.
Both take an i32 byte length, read UTF-8 at offset zero and return the byte length of UTF-8 output at offset zero.

1. `request` receives the configured item IDs as a JSON array. Return one HTTPS URL, or zero bytes for an offline board.
2. `render` receives the JSON response, or zero bytes offline. Return plain text, up to four lines of 80 characters.

Each call has 2.5 seconds and 1,024 output bytes. The module size limit is 32 KiB. Tables, start functions,
private memories and host functions are unavailable. The client draws the 3D frame and handles picking.

The client checks each URL before a credential-free GET with no redirects or referrer.
A star stands for one nonempty path segment or query value. Hosts are literal.
Requests go directly from each device, so endpoints must allow browser CORS and can see the user's IP and query.
Responses are limited to 2 MB and 15 seconds. Enabled boards refresh every 15 minutes while in the office.
Disabling or uninstalling cancels outstanding requests.
