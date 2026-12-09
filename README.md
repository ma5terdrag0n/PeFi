# PeFi

Personal Finance Portfolio Aggregator & AI Research Assistant built with **Node.js (Express + TypeScript)** and **React (Vite + TypeScript + Tailwind CSS)**.

## Features

- **Left Navigation**: Includes **Portfolio** (set as home `/`) and **Settings** (`/settings`), ready for future modules.
- **Broker API Connections**:
  - **Zerodha Kite Connect v3** (`kiteconnect` official Node SDK): Fetches both equity holdings (`getHoldings`) and Coin mutual fund holdings (`getMFHoldings`), with backend token refresh (`renewAccessToken`) and request-token session exchange (`generateSession`).
  - **Upstox API v2** (`upstox-js-sdk` official Node SDK): Fetches both equity holdings (`PortfolioApi.getHoldings` / `/v2/portfolio/long-term-holdings`) and mutual fund holdings (`MutualFundApi.getMutualFundHoldings` / `/v2/mf/holdings`), with OAuth authorization dialog redirect and backend code exchange (`LoginApi.token`).
  - **Demo Portfolio Mode**: Built-in sample Zerodha + Upstox dataset (16 aggregated stocks & mutual funds) so you can test the dashboard and AI agent immediately without live broker keys.
- **Aggregated Portfolio Dashboard**:
  - Prompts you to connect a broker when none is configured.
  - **Summary Row**: Displays Total Portfolio Value, Total Invested, and Total Returns (amount + percentage) across all connected brokers.
  - **Scrollable Investments Table**: Displays Stock / Mutual Fund name, asset type, broker tags, Invested, Current, and Returns — sized to show ~10 rows with a sticky header and smooth scrolling for additional holdings, plus search and asset-type filters.
- **Backend-Only AI Portfolio Agent (Right Pane)**:
  - Chat with a **Google Gemini** model (configurable token and model ID in Settings) about your live aggregated portfolio.
  - All LLM calls run exclusively on the Node backend through an extensible `LlmProvider` interface (`server/src/llm/`).
- **Encrypted Local Credential Storage**:
  - Broker tokens and LLM API keys are encrypted at rest with **AES-256-GCM** in `server/data/store.enc.json` (using `PEFI_ENCRYPTION_KEY` or an auto-generated key in `server/data/.master.key`, both gitignored).
  - Raw secrets are never returned to the React frontend.

## Project Structure

```text
PeFi/
├── package.json                 # Root npm workspaces & dev/build/test scripts
├── client/                      # React + Vite + TypeScript frontend
│   └── src/
│       ├── api/client.ts        # Typed backend API client
│       ├── components/          # Sidebar, HoldingsTable, PortfolioChatPane
│       ├── pages/               # PortfolioPage (Home), SettingsPage
│       └── utils/format.ts      # INR & percentage formatters
└── server/                      # Node + Express + TypeScript backend
    ├── src/
    │   ├── brokers/             # Zerodha, Upstox, and Demo adapters
    │   ├── llm/                 # Extensible LlmProvider registry + Gemini provider
    │   ├── routes/              # /api/portfolio, /api/settings, /api/chat
    │   ├── services/            # Portfolio aggregation & auto-refresh service
    │   └── storage/             # AES-256-GCM encrypted local JSON store
    └── tests/                   # Node test suite
```

## Getting Started

### Prerequisites

- Node.js `>= 20` (tested on `v22.20.0`)
- npm `>= 10`

### Installation

```bash
npm install
```

### Running in Development

Starts both the Node API server (`http://localhost:4000`) and Vite React dev server (`http://localhost:5173`, proxying `/api` to port `4000`):

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

### Environment Variables (Optional)

Copy `server/.env.example` to `server/.env` if you want to customize the server port or supply your own encryption passphrase:

```bash
PORT=4000
PEFI_ENCRYPTION_KEY=your-secret-passphrase
```

If `PEFI_ENCRYPTION_KEY` is omitted, the backend automatically generates and persists a 256-bit key in `server/data/.master.key`.

## Configuring Brokers & Gemini AI

1. Open **Settings** from the left navigation.
2. **Brokers**:
   - **Zerodha**:
     1. In your Kite Developer Console app, set the Redirect URL to `http://localhost:5173/settings` (or `http://localhost:5173/api/settings/brokers/zerodha/callback`).
     2. Enter your Kite `API Key` and `API Secret` in **Settings** and click **Save Zerodha** (or click **Login with Zerodha Kite** directly).
     3. You are redirected to Kite's login URL (`kc.getLoginURL()`). After signing in, Kite redirects back with `?request_token=...`, and the backend initializes a fresh `KiteConnect` client to call `kc.generateSession(request_token, api_secret)`, persisting the encrypted `access_token` and user session.
     4. You can also expand **Manual Request Token / Direct Token** to paste a `request_token` or `access_token` manually.
   - **Upstox**:
     1. In your Upstox Developer App, set the Redirect URI to `http://localhost:5173/settings` (or `http://localhost:5173/api/settings/brokers/upstox/callback`).
     2. Enter your Upstox `API Key (Client ID)`, `API Secret (Client Secret)`, and `Redirect URI` in **Settings**, then click **Login with Upstox**.
     3. After signing in, Upstox redirects back with `?code=...`, and the backend exchanges it via `upstox-js-sdk`'s `LoginApi.token()` (`grantType: "authorization_code"`) and encrypts the resulting `access_token`.
     4. You can also expand **Manual Auth Code / Direct Token** to paste an authorization `code` or `access_token` manually.
   - **Demo Mode**: Click **Enable Demo Mode** to explore the dashboard immediately with sample holdings.
3. **LLM Agent**:
   - Select **Google Gemini**, pick a model (e.g. `gemini-2.5-flash`, `gemini-2.5-pro`, or a custom model ID), paste your Gemini API token, and click **Save LLM Settings** (and optionally **Test Connection**).
4. Return to **Portfolio** to view your aggregated holdings and ask the right-pane AI agent questions about your investments.

## Scripts

- `npm run dev` — Run backend and frontend concurrently in watch mode.
- `npm run build` — Typecheck and build both `@pefi/server` and `@pefi/client`.
- `npm test` — Run backend unit and API integration tests.
- `npm start` — Start the compiled server (serves `client/dist` when `NODE_ENV=production`).

## License

See [LICENSE](./LICENSE).
