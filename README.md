# DexTrading MCP server

[DexTrading](https://dextrading.com)'s free MCP server for AI assistants: find on-chain traders worth copying, read a
wallet's report card, compare wallets, build a copy group, and see what proven wallets are buying and which meme coin
narratives lead a chain now.

- **Read-only.** Seven tools that read rankings, wallet results and narratives. Nothing is bought or sold.
- **No account, no API key.**
- **No dependencies.** About 200 lines of plain JavaScript you can read in a few minutes: [`src/bridge.js`](src/bridge.js).
- **Dated answers.** Answers say when their numbers were read, in UTC.

This package runs on your computer and passes your assistant's requests to DexTrading's server, where the rankings are
made. If your assistant can connect to a web address, you don't need it: add `https://dextrading.com/api/mcp` instead
([how, for each assistant](https://dextrading.com/mcp)).

## Try it on Glama

[![DexTrading MCP server on Glama](https://glama.ai/mcp/servers/DexTradingApp/dextrading-mcp/badges/score.svg)](https://glama.ai/mcp/servers/DexTradingApp/dextrading-mcp)

On [Glama](https://glama.ai/mcp/servers/DexTradingApp/dextrading-mcp) you can browse the tools, see the server's quality score, and test it online with
[MCP Inspector](https://glama.ai/mcp/inspector) before you install it.

## Setup

You need [Node.js](https://nodejs.org) 20.3 or newer and [Git](https://git-scm.com). The package installs from this
repository and isn't on npm. Test the connection first:

```bash
npx -y github:DexTradingApp/dextrading-mcp --check
```

**Claude Code**

```bash
claude mcp add dextrading -- npx -y github:DexTradingApp/dextrading-mcp
```

**Codex**

```bash
codex mcp add dextrading -- npx -y github:DexTradingApp/dextrading-mcp
```

**Claude Desktop, Cursor, Gemini CLI and most other apps** (in the app's MCP settings file):

```json
{
  "mcpServers": {
    "dextrading": {
      "command": "npx",
      "args": ["-y", "github:DexTradingApp/dextrading-mcp"]
    }
  }
}
```

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "dextrading": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "github:DexTradingApp/dextrading-mcp"]
    }
  }
}
```

On Windows, if `npx` isn't found, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "github:DexTradingApp/dextrading-mcp"]`.

**Docker**

```bash
docker build -t dextrading-mcp https://github.com/DexTradingApp/dextrading-mcp.git
docker run -i --rm dextrading-mcp --check
```

Then use `"command": "docker"` with `"args": ["run", "-i", "--rm", "dextrading-mcp"]`.

## What to ask

- Who should I copy on Solana this week?
- Is this wallet worth copying? *(paste the address)*
- Compare these three wallets.
- Build me a copy group of swing traders on Base.
- What are proven wallets buying on BNB Chain today?
- Which meme coin narratives lead Solana now, and who is trading them well?

## Tools

| Tool | What it answers | Chains |
|---|---|---|
| `find_traders_to_copy` | The best traders to copy, each with a report card | Solana, BNB Chain, Base, Robinhood Chain |
| `trader_report_card` | One wallet's rank, profit, win rate, red flags and verdict | those and Ethereum, Arbitrum, Optimism |
| `compare_traders` | 2 to 5 wallets side by side and the coins they bought in common | those and Ethereum, Arbitrum, Optimism |
| `build_copy_squad` | A copy group: several proven traders copied as one, buying a coin only when enough of them agree | Solana, BNB Chain, Base, Robinhood Chain |
| `smart_money_buying_now` | The coins proven wallets are buying | those and Ethereum, Arbitrum, Optimism |
| `narratives_now` | The meme coin narratives leading a chain, their top coins and why each trends | Solana, BNB Chain, Base, Ethereum, Robinhood Chain |
| `narrative_traders_to_copy` | The proven wallets buying a narrative's coins, and a copy group of them | Solana, BNB Chain, Base, Robinhood Chain |

The list comes from the server, so new tools appear without an update of this package.

## Copy trading and costs

The tools are free, and so is building a copy group. Answers can carry a link that opens DexTrading's copy form filled in.
Nothing trades until you confirm there and fund a copy wallet; each copied meme coin trade then costs 2%.

Amounts are US dollars and all figures are past results. The answers are general information, the same for everyone, and
not personal investment advice: they are made without knowing your finances, goals or risk. DexTrading is not paid to
promote any coin or trader and holds no positions in what it covers.

## What it sends

- Your assistant's MCP messages, for example the chain or wallet you ask about, go to `https://dextrading.com/api/mcp` over
  HTTPS, with this package's name and version. The [privacy policy](https://dextrading.com/privacy-policy) applies.
- It reads no files, stores nothing, never asks for a key or a wallet connection, and connects to no other address.
- `DEXTRADING_MCP_URL` changes the address for development. Only `https://`, or `http://` on your own computer, is accepted.

## Development

```bash
npm test            # against a local test server
npm run test:live   # every tool, against DexTrading's live server
```

Questions and problems: [open an issue](https://github.com/DexTradingApp/dextrading-mcp/issues) or
[write to us](https://dextrading.com/contact).

## License

[MIT](LICENSE)
