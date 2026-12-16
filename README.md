<div align="center">

# PeFi

**Your self-hosted Personal Finance Portfolio Aggregator & AI Research Assistant.**  
Unify stocks and mutual funds across multiple Zerodha and Upstox accounts, visualize allocation and growth, and chat with an AI analyst — all running locally on your machine with encrypted credentials.

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)

</div>

---

## Why PeFi?

If you invest across multiple brokers or manage family accounts (yours, parents', joint accounts), checking your true total net worth, overlap, and returns usually means juggling multiple apps and spreadsheets.

**PeFi solves this in one local dashboard:**

- **One Unified Portfolio** — Automatically combines equity and mutual fund holdings across **Zerodha Kite** and **Upstox** by ISIN, showing your true total invested amount, current value, and P&L.
- **Multi-Account Tagging** — Connect multiple accounts per broker, label them with custom tags (e.g. `Personal`, `Dad`, `Joint`), and slice your dashboard, charts, and AI analysis by any combination of tags.
- **Built-in AI Portfolio Agent** — Ask Google Gemini questions about concentration risk, laggards, or allocation, and get structured Markdown tables and interactive charts right in the side pane.
- **Privacy-First by Design** — Runs 100% locally. Broker tokens, TOTP secrets, and LLM API keys are encrypted on disk with **AES-256-GCM** and never sent to the browser. Toggle **Privacy Mode** to mask rupee values in the UI and send only percentages/ratios to the AI.
- **Instant Demo Mode** — Try the full dashboard, charts, tag filters, and AI assistant immediately with sample data — no broker keys required.

---

## Table of Contents

- [Quick Start (2 Minutes)](#-quick-start-2-minutes)
- [What You Get](#-what-you-get)
- [Connecting Brokers & AI](#-connecting-brokers--ai)
- [Privacy & Architecture](#-privacy--architecture)
- [Configuration & Scripts](#-configuration--scripts)
- [Project Structure](#-project-structure)
- [Extending & Contributing](#-extending--contributing)
- [License & Disclaimer](#-license--disclaimer)

---

## 🚀 Quick Start (2 Minutes)

### Prerequisites

- **Node.js `>= 20`**
- **npm `>= 10`**

### 1. Install & Run

```bash
npm install
npm run dev
```

This starts both:
- **Web App**: [http://localhost:5173](http://localhost:5173)
- **Local API Server**: [http://localhost:4000](http://localhost:4000)

### 2. Explore Right Away

Open **[http://localhost:5173](http://localhost:5173)** in your browser:

- **Want to test immediately?** Click **Load Demo Portfolio** on the home screen to load a sample Zerodha + Upstox portfolio (16 holdings across stocks and mutual funds).
- **Ready to connect your own accounts?** Click **Add Broker in Settings** (or go to **Settings** in the sidebar).

---

## ✨ What You Get

### Portfolio Dashboard
- **Summary Cards**: Live totals for **Total Portfolio Value**, **Total Invested**, and **Total Returns** (INR + `%`), dynamically recalculated as you toggle account tags.
- **Multi-Select Tag Filters**: Filter your view by individual or combined account tags (`Select All`, `Personal`, `Dad`, `Demo`, etc.), with status indicators and last-fetched timestamps.
- **Interactive Charts**:
  - **Asset Distribution** — Pie/donut breakdown of Stocks vs. Mutual Funds with hover details.
  - **Growth per Tag** — Compare net return `%` or `Invested vs Current` value across your tagged accounts.
- **Searchable, Sortable Investments Table**: Search by stock/fund name, ticker, broker, or tag; filter by `ALL`, `STOCK`, or `MUTUAL_FUND`; sort by Invested, Current, or Returns; and inspect per-broker/tag breakdowns.
- **Resilient Cached Fallback**: If a broker session expires or fails during sync, PeFi preserves your last fetched holdings and clearly flags which tag needs re-authentication.

### AI Portfolio Agent
- **Context-Aware Analysis**: Aware of whichever account tags you currently have selected.
- **One-Click Insights & Follow-ups**: Jump straight into concentration checks, top laggards, or comparisons from the dashboard insight bar or chat starters.
- **Rich Visual Answers**: Renders GitHub-Flavored Markdown tables and interactive inline charts (`pie`, `donut`, `bar`, `horizontal_bar`, `line`) directly inside the chat.
- **Expandable Workspace & Model Switcher**: Pop the chat pane out into a wider view, switch Gemini models on the fly, or toggle **AI Privacy Mode** at any time.

### Comfort & Control
- **Hide Amounts (`Eye` toggle)**: Mask rupee amounts across the dashboard for screen-sharing or public spaces.
- **Light & Dark Mode**: Switch themes anytime from the sidebar.

---

## 🔌 Connecting Brokers & AI

Go to **Settings** (`/settings`) in the left sidebar to configure your accounts and AI token.

<details>
<summary><strong>1. Connect Zerodha Kite Connect (Equities + Coin Mutual Funds)</strong></summary>

PeFi supports two ways to authenticate Zerodha accounts:

#### Option A: Standard OAuth Login
1. In your [Kite Developer Console](https://developers.kite.trade/) app, set the **Redirect URL** to:
   ```text
   http://localhost:5173/settings
   ```
2. In PeFi **Settings**, click **Add Broker API** and select **Zerodha Kite**.
3. Give the account a unique **Account Tag** (e.g., `Personal`, `Mom`), enter your **API Key** and **API Secret**, and click **Save & Login with Kite**.
4. Sign in on Kite — you'll be redirected back to PeFi, where the backend exchanges the `request_token` for an encrypted `access_token`.

#### Option B: Automated TOTP + Password Login (Optional)
1. When adding or editing a Zerodha account, enter your **API Key**, **API Secret**, **Kite User ID**, **Kite Password**, and Base32 **TOTP Secret** (or `otpauth://` secret).
2. PeFi generates TOTP codes locally (`server/src/brokers/totp.ts`), completes the Kite login/2FA handshake to obtain a `request_token`, exchanges it for an `access_token`, and auto-refreshes expired sessions without a manual browser login. You can remove the saved TOTP secret anytime from the account editor.

*Optional*: Expand the advanced section in the modal to paste a `request_token` or `access_token` manually.

</details>

<details>
<summary><strong>2. Connect Upstox API v2 (Equities + Mutual Funds)</strong></summary>

PeFi supports two ways to authenticate Upstox accounts:

#### Option A: Standard OAuth Login
1. In your Upstox Developer App, set the **Redirect URI** to:
   ```text
   http://localhost:5173/settings
   ```
2. In PeFi **Settings**, click **Add Broker API** → **Upstox API v2**.
3. Enter a unique **Account Tag**, your **API Key (Client ID)**, **API Secret (Client Secret)**, and **Redirect URI**, then click **Login with Upstox**.

#### Option B: Automated TOTP + PIN Login (Optional)
1. When adding or editing an Upstox account, enter your **API Key**, **Redirect URI**, Base32 **TOTP Secret** (or `otpauth://` secret), and **6-digit Login PIN**.
2. PeFi can generate TOTP codes locally (`server/src/brokers/totp.ts`) and automatically refresh your session without a manual browser login. You can remove the saved TOTP secret anytime from the account editor.

*Optional*: You can also paste an authorization `code` or `access_token` manually in the advanced section.

</details>

<details>
<summary><strong>3. Configure Google Gemini AI</strong></summary>

1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/).
2. Open **Settings** → **LLM Agent** in PeFi.
3. Choose **Google Gemini**, select a model (such as `gemini-2.5-flash`, `gemini-2.5-pro`, or enter a custom model ID), and paste your API key.
4. Click **Test Connection** to verify, then **Save LLM Settings**.
5. Return to **Portfolio** and ask the right-hand AI pane anything about your holdings!

</details>

---

## 🔒 Privacy & Architecture

PeFi is built so your financial data and API secrets stay under your control:

```mermaid
flowchart LR
    Browser["React UI\n(localhost:5173)"] -->|"/api/* (masked secrets only)"| Server["Node + Express API\n(localhost:4000)"]
    Server <-->|"AES-256-GCM"| Store["Local Encrypted Store\n(server/data/store.enc.json)"]
    Server -->|"Holdings Sync"| Brokers["Zerodha Kite / Upstox APIs"]
    Server -->|"Portfolio Context\n(or % only in Privacy Mode)"| LLM["Google Gemini API"]
```

- **AES-256-GCM Encrypted Vault**: All broker credentials, access tokens, TOTP secrets, PINs, and Gemini API keys are encrypted at rest in `server/data/store.enc.json`.
- **Auto-Managed or Custom Key**: By default, PeFi generates a 256-bit key at `server/data/.master.key` (both `server/data/` and `*.master.key` / `*.enc.json` are gitignored). You can also supply your own passphrase via `PEFI_ENCRYPTION_KEY`.
- **Zero Secret Leakage to Browser**: Settings endpoints return only masked metadata (e.g., `hasApiKey`, `apiKeyMasked`) to the React app.
- **Two-Layer Privacy Controls**:
  - **UI Masking**: Hides INR values on screen with `*****`.
  - **AI Privacy Mode**: Strips all absolute rupee amounts and share quantities before calling Gemini, sharing only portfolio allocation `%` and return `%`.

---

## ⚙️ Configuration & Scripts

### Environment Variables (Optional)

Copy [`server/.env.example`](server/.env.example) to `server/.env` if you want to change the API port or provide a custom encryption passphrase:

```env
PORT=4000
PEFI_ENCRYPTION_KEY=your-secret-passphrase
```

PeFi includes anonymous usage analytics via **Google Analytics 4 (`gtag.js`)** enabled by default using PeFi's public Measurement ID (`G-QDBYZ1DY6S`). To override it with your own GA4 Measurement ID (`G-...`) or GTM Container ID (`GTM-...`), or to disable analytics at build time, copy [`client/.env.example`](client/.env.example) to `client/.env`:

```env
# Optional: override with your own GA4/GTM ID, or set to "disabled"
VITE_GA_MEASUREMENT_ID=disabled
```

- Users can opt out anytime in **Settings → Privacy & Usage Analytics** (or by setting `VITE_GA_MEASUREMENT_ID=disabled`).
- For full GA4 property setup, custom dimension/metric registration, and Exploration report recipes, see [docs/GA4_ANALYTICS_SETUP.md](docs/GA4_ANALYTICS_SETUP.md).
- **Tracked events & user properties** (no API keys, tokens, account tags, portfolio values, or chat text are ever sent):
  - `webapp_first_open` (plus GA4 `first_visit`) — unique first-time webapp opens per browser
  - `broker_registered` / `broker_oauth_connected` / `broker_removed` + user properties (`registered_brokers_count`, `connected_brokers_count`, `unique_broker_platforms_count`) — brokers registered per user
  - `ai_agent_setup` / `ai_agent_connection_tested` + user property (`ai_agent_configured`) — AI agent setup counts
  - `ai_agent_interaction` / `ai_agent_interaction_result` / `ai_agent_opened` / `ai_agent_model_changed` — AI agent interaction counts

### NPM Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Express backend (`:4000`) and Vite React frontend (`:5173`) in watch mode |
| `npm run build` | Type-checks and builds both `@pefi/server` and `@pefi/client` |
| `npm test` | Runs the server unit and API integration test suite (`node --test`) |
| `npm start` | Runs the compiled backend (`NODE_ENV=production` also serves `client/dist`) |

### Running in Production Locally

```bash
npm run build
NODE_ENV=production npm start
```

On Windows PowerShell:

```powershell
npm run build
$env:NODE_ENV="production"; npm start
```

---

## 📁 Project Structure

```text
PeFi/
├── package.json                 # Root npm workspaces & dev/build/test scripts
├── client/                      # React 19 + Vite + TypeScript + Tailwind CSS v4 frontend
│   ├── src/
│   │   ├── api/client.ts        # Typed backend API client
│   │   ├── components/          # Sidebar, HoldingsTable, PortfolioCharts, PortfolioChatPane, BrokerAccountModal
│   │   ├── context/             # ThemeContext (Light / Dark mode)
│   │   ├── pages/               # PortfolioPage (/), SettingsPage (/settings)
│   │   └── utils/               # INR/pct formatters, chart math, chat markdown & chart parsers
│   └── tests/                   # Frontend utility unit tests
└── server/                      # Node + Express + TypeScript backend
    ├── src/
    │   ├── brokers/             # Zerodha, Upstox (+ TOTP), and Demo adapters
    │   ├── llm/                 # Extensible LlmProvider interface, registry, and Gemini provider
    │   ├── routes/              # /api/portfolio, /api/settings, /api/chat, /api/health
    │   ├── services/            # Multi-account aggregation, tag filtering & cached sync fallback
    │   └── storage/             # AES-256-GCM encrypted local JSON store
    └── tests/                   # Backend unit & API integration tests
```

---

## 🛠️ Extending & Contributing

Contributions are welcome! PeFi is designed with clean abstractions so you can add new brokers or AI providers easily:

- **Add a Broker Adapter**: Implement `BrokerAdapter<TCreds>` in [`server/src/brokers/types.ts`](server/src/brokers/types.ts) and wire it into [`server/src/services/portfolioService.ts`](server/src/services/portfolioService.ts).
- **Add an LLM Provider**: Implement `LlmProvider` in [`server/src/llm/types.ts`](server/src/llm/types.ts) and register it in [`server/src/llm/registry.ts`](server/src/llm/registry.ts).

Before opening a PR:
1. Run `npm run build` to verify TypeScript compilation across both workspaces.
2. Run `npm test` to ensure all backend tests pass.
3. Never commit `server/data/` or `.env` files.

---

## 📄 License & Disclaimer

- **License**: Apache License 2.0 — see [LICENSE](./LICENSE).
- **Disclaimer**: PeFi is an open-source personal portfolio tracking and research tool. AI-generated insights are for informational purposes only and do not constitute financial or investment advice.
