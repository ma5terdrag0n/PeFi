# Google Analytics 4 (GA4) Setup Guide for PeFi

This guide walks through setting up Google Analytics 4 (GA4) to receive, register, and report on all custom events and user properties emitted by PeFi.

---

## 1. Create a GA4 Property & Web Data Stream

1. Open [Google Analytics](https://analytics.google.com/) and go to **Admin** (gear icon, bottom-left).
2. Create a **Property** (or select an existing one).
3. Under **Data collection and modification → Data streams**, click **Add stream → Web**.
4. Enter your site URL (e.g., `https://pefi.com` or `http://localhost:5173`) and a stream name (e.g., `pefi`), then click **Create stream**.
5. Copy the **Measurement ID** (`G-XXXXXXXXXX`).

---

## 2. Configure PeFi with Your Measurement ID

PeFi's analytics module ([`client/src/utils/analytics.ts`](../client/src/utils/analytics.ts)) loads `gtag.js` dynamically at startup.

- By default, if `VITE_GA_MEASUREMENT_ID` is unset, PeFi uses `DEFAULT_GA_MEASUREMENT_ID` (`G-QDBYZ1DY6S`).
- To point PeFi to **your own** GA4 property (or a Google Tag Manager container ID `GTM-XXXXXXXX`), copy [`client/.env.example`](../client/.env.example) to `client/.env`:

```env
VITE_GA_MEASUREMENT_ID=G-XXXXXXXXXX
```

- To disable analytics at build time, set:

```env
VITE_GA_MEASUREMENT_ID=disabled
```

- Restart `npm run dev` (or rebuild with `npm run build`) after changing `client/.env`.
- End users can also opt out anytime in the UI via **Settings → Privacy & Usage Analytics**.

---

## 3. Events & User Properties Emitted by PeFi

### Events

| Event Name | Trigger Location | Parameters |
| :--- | :--- | :--- |
| `webapp_first_open` | [`main.tsx`](../client/src/main.tsx) (`initAnalytics`, once per browser `localStorage`) | `app_name` (`"PeFi"`) |
| `page_view` | [`App.tsx`](../client/src/App.tsx) (route changes, query strings stripped) | `page_path` (`"/"` \| `"/settings"`), `page_title` |
| `broker_registered` | [`BrokerAccountModal.tsx`](../client/src/components/BrokerAccountModal.tsx) (`mode === 'add'`) | `broker` (`"zerodha"` \| `"upstox"` \| `"indmoney"`), `auth_method` (`"totp"` \| `"oauth"` \| `"access_token"`), `total_brokers_count`, `unique_broker_platforms_count`, `transport_type` (`"beacon"` on OAuth redirect) |
| `broker_oauth_connected` | [`SettingsPage.tsx`](../client/src/pages/SettingsPage.tsx) (OAuth redirect completion) | `broker`, `total_brokers_count`, `connected_brokers_count` |
| `broker_removed` | [`SettingsPage.tsx`](../client/src/pages/SettingsPage.tsx) (`handleDeleteAccount`) | `broker`, `total_brokers_count`, `unique_broker_platforms_count` |
| `ai_agent_setup` | [`SettingsPage.tsx`](../client/src/pages/SettingsPage.tsx) (`handleSaveLlm`) | `provider` (`"gemini"`), `model`, `is_initial_setup` (`boolean`), `api_key_updated` (`boolean`) |
| `ai_agent_connection_tested` | [`SettingsPage.tsx`](../client/src/pages/SettingsPage.tsx) (`handleTestLlm`) | `provider`, `model`, `success` (`boolean`) |
| `ai_agent_model_changed` | [`PortfolioChatPane.tsx`](../client/src/components/PortfolioChatPane.tsx) (`handleModelChange`) | `provider`, `model` |
| `ai_agent_opened` | [`App.tsx`](../client/src/App.tsx) & [`PortfolioPage.tsx`](../client/src/pages/PortfolioPage.tsx) | `trigger` (`"sidebar"` \| `"mobile_fab"` \| `"insight_bridge"`) |
| `ai_agent_interaction` | [`PortfolioChatPane.tsx`](../client/src/components/PortfolioChatPane.tsx) (`sendMessage`) | `interaction_source` (`"manual_input"` \| `"insight_card"` \| `"starter_prompt"` \| `"follow_up"`), `model`, `privacy_mode` (`boolean`), `is_new_session` (`boolean`), `selected_tags_count` (`number`) |
| `ai_agent_interaction_result` | [`PortfolioChatPane.tsx`](../client/src/components/PortfolioChatPane.tsx) (`sendMessage` settle) | `interaction_source`, `model`, `status` (`"success"` \| `"error"`) |

### User Properties

Synced on startup ([`App.tsx`](../client/src/App.tsx)) and after broker/LLM changes ([`SettingsPage.tsx`](../client/src/pages/SettingsPage.tsx), [`BrokerAccountModal.tsx`](../client/src/components/BrokerAccountModal.tsx)):

| User Property | Type | Meaning |
| :--- | :--- | :--- |
| `registered_brokers_count` | Number | Total broker accounts configured for this user |
| `connected_brokers_count` | Number | Number of enabled broker accounts with an active access token |
| `unique_broker_platforms_count` | Number | Distinct broker platforms configured (`0`–`3`) |
| `demo_mode_enabled` | Boolean | Whether Demo Portfolio mode is enabled |
| `ai_agent_configured` | Boolean | Whether an LLM provider key and model are configured |

---

## 4. Register Custom Definitions in GA4 Admin

GA4 collects raw event parameters and user properties automatically, **but you must register them as Custom Definitions** before you can use them in standard reports and Explorations (takes effect for new data going forward, usually visible within 24–48 hours).

Go to **GA4 → Admin → Data display → Custom definitions**.

### A. Custom Dimensions (Event-scoped)

Click **Create custom dimension** with **Scope = Event** for each parameter you want to slice by:

| Dimension Name | Scope | Event Parameter |
| :--- | :--- | :--- |
| `Broker Platform` | Event | `broker` |
| `Broker Auth Method` | Event | `auth_method` |
| `AI Interaction Source` | Event | `interaction_source` |
| `AI Model` | Event | `model` |
| `AI Privacy Mode` | Event | `privacy_mode` |
| `AI Initial Setup` | Event | `is_initial_setup` |
| `AI API Key Updated` | Event | `api_key_updated` |
| `AI New Session` | Event | `is_new_session` |
| `AI Open Trigger` | Event | `trigger` |
| `AI Interaction Status` | Event | `status` |

### B. Custom Dimensions (User-scoped)

Click **Create custom dimension** with **Scope = User** for per-user attributes:

| Dimension Name | Scope | User Property |
| :--- | :--- | :--- |
| `Registered Brokers (User)` | User | `registered_brokers_count` |
| `Connected Brokers (User)` | User | `connected_brokers_count` |
| `Unique Broker Platforms (User)` | User | `unique_broker_platforms_count` |
| `Demo Mode Enabled` | User | `demo_mode_enabled` |
| `AI Agent Configured` | User | `ai_agent_configured` |

### C. Custom Metrics (Event-scoped)

Switch to the **Custom metrics** tab and click **Create custom metric** for numeric event parameters you want to sum or average:

| Metric Name | Scope | Event Parameter | Unit of Measurement |
| :--- | :--- | :--- | :--- |
| `Total Brokers on Event` | Event | `total_brokers_count` | Standard |
| `Connected Brokers on Event` | Event | `connected_brokers_count` | Standard |
| `Unique Broker Platforms on Event` | Event | `unique_broker_platforms_count` | Standard |
| `Selected Tags Count` | Event | `selected_tags_count` | Standard |

### D. Optional: Mark Key Events

Under **Admin → Data display → Events**, once events appear, you can toggle **Mark as key event** for core funnel milestones:
- `webapp_first_open`
- `broker_registered`
- `ai_agent_setup`
- `ai_agent_interaction`

---

## 5. Build Reports for Your Core Metrics

Once data is flowing and custom definitions are registered, go to **Explore → Free form** to build dashboards for each KPI:

1. **Unique downloads / first-time opens of the webapp**
   - **Reports → Engagement → Events → `webapp_first_open`** (view **Event count** and **Total users**), alongside GA4's built-in `first_visit`.
2. **Number of brokers registered per user**
   - **Explore → Free form**:
     - **Rows**: `Registered Brokers (User)` (`registered_brokers_count`)
     - **Values**: `Total users` (or `Active users`)
   - This shows how many users have `0`, `1`, `2`, `3+` brokers registered. Add **Broker Platform** (`broker`) + `Event count` filtered to `Event name = broker_registered` to see registrations by Zerodha / Upstox / INDmoney.
3. **Number of times user sets up AI agent**
   - **Explore → Free form**:
     - **Filter**: `Event name exactly matches ai_agent_setup`
     - **Rows**: `AI Initial Setup` (`is_initial_setup`), `AI Model` (`model`)
     - **Values**: `Event count`, `Total users`
4. **Number of times user interacted with AI agent**
   - **Explore → Free form**:
     - **Filter**: `Event name exactly matches ai_agent_interaction`
     - **Rows**: `AI Interaction Source` (`interaction_source`), `AI Model` (`model`), `AI Privacy Mode` (`privacy_mode`)
     - **Values**: `Event count`, `Event count per active user`, `Total users`

---

## 6. Verify Events Live

1. **GA4 Realtime**: Open **Reports → Realtime** and check the **Event count by Event name** card within 10–30 seconds of triggering an action in PeFi.
2. **GA4 DebugView**: Enable the **Google Analytics Debugger** browser extension on your PeFi tab and open **Admin → Data display → DebugView** to see live event payloads and user property updates.
3. **Browser DevTools**:
   - Check the **Network** tab for `gtag/js?id=...` and `google-analytics.com/g/collect` requests (`en` = event name, `ep.*` / `epn.*` = event params, `up.*` / `upn.*` = user properties).
   - Ensure ad-blockers / Brave Shields are disabled for `localhost` during testing and **Settings → Privacy & Usage Analytics** is **Active**.
   - To re-trigger `webapp_first_open` locally, delete `pefi-analytics-first-open-tracked` in DevTools → Application → Local Storage and reload.

---

## 7. Privacy Safeguards

PeFi never sends sensitive or personally identifiable data to Google Analytics:
- **Excluded**: Broker API keys/secrets, OAuth tokens/codes, TOTP secrets/PINs, broker user IDs/names, custom account tags, portfolio holdings, rupee/USD amounts, and AI chat prompt/response text.
- **URL Stripping**: `trackPageView` strips all query strings and hashes before sending `page_path` so OAuth callback parameters (`?request_token=...`, `?code=...`) are never logged.
