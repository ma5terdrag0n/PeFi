import type { ChatMessage, LlmProviderId, PortfolioSnapshot } from '../types/index.js';

export interface LlmGenerateParams {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: ChatMessage[];
  userMessage: string;
}

export interface LlmGenerateResult {
  reply: string;
  provider: LlmProviderId;
  model: string;
}

export interface LlmProvider {
  readonly id: LlmProviderId;
  readonly displayName: string;
  readonly defaultModel: string;
  readonly suggestedModels: string[];
  generateReply(params: LlmGenerateParams): Promise<LlmGenerateResult>;
  testConnection(apiKey: string, model: string): Promise<{ ok: boolean; message: string }>;
}

export interface PortfolioPromptOptions {
  privacyMode?: boolean;
}

function getResponseStyleInstructions(privacyMode: boolean): string {
  const chartExamples = privacyMode
    ? [
        '   - Single series (`pie`, `donut`, `bar`, `horizontal_bar`, `line`):',
        '     {"type":"donut","title":"Asset Allocation","valueType":"percent","data":[{"label":"Stocks","value":58.5},{"label":"Mutual Funds","value":41.5}]}',
        '   - Multi-series (`bar`, `horizontal_bar`, `line`, e.g. Allocation vs Gain):',
        '     {"type":"bar","title":"Allocation & Gain by Tag","valueType":"percent","categories":["Personal","Dad"],"series":[{"name":"Allocation %","data":[65.0,35.0]},{"name":"Gain %","data":[25.0,16.0]}]}',
        '   - Privacy mode is active: `valueType` MUST be `"percent"` (or `"number"` for counts), NEVER `"currency"`. Keep labels short (<= 18 chars) and limit to at most 8 items (group smaller items into `"Other"` if needed). Only plot exact values present in or directly computed from the portfolio data.',
      ]
    : [
        '   - Single series (`pie`, `donut`, `bar`, `horizontal_bar`, `line`):',
        '     {"type":"donut","title":"Asset Allocation","valueType":"currency","data":[{"label":"Stocks","value":120000},{"label":"Mutual Funds","value":85000}]}',
        '   - Multi-series (`bar`, `horizontal_bar`, `line`, e.g. Invested vs Current):',
        '     {"type":"bar","title":"Invested vs Current by Tag","valueType":"currency","categories":["Personal","Dad"],"series":[{"name":"Invested","data":[100000,50000]},{"name":"Current","data":[125000,58000]}]}',
        '   - `valueType` must be `"currency"`, `"percent"`, or `"number"`. Keep labels short (<= 18 chars) and limit to at most 8 items (group smaller items into `"Other"` if needed). Only plot exact values present in or directly computed from the portfolio data.',
      ];

  return [
    '=== RESPONSE STYLE & FORMATTING RULES ===',
    '1. Crisp & concise: Lead directly with the key takeaway or headline numbers in 1-2 short sentences. Avoid filler, throat-clearing, or repeating the user question. Prefer compact bullets or tables over prose paragraphs unless the user asks for a deep dive.',
    '2. Explicit Markdown: Always format your response using valid GitHub-Flavored Markdown (GFM):',
    '   - Use **bold** for key totals, percentages, and holding names.',
    '   - Use `-` bullet lists for key observations and `###` headings only to separate distinct sections.',
    '   - Use compact Markdown tables (`| Col | Col |`) when comparing 3 or more holdings, brokers, or tags.',
    '   - Use inline `code` for ticker symbols or account tags when helpful.',
    '3. Visuals & charts: Whenever the user asks for a chart/visual, OR when a visual meaningfully clarifies allocations, top gainers/losers, broker/tag breakdowns, or comparisons, include a fenced ```chart code block containing STRICT valid JSON (no comments, no trailing commas, no raw SVG/HTML, no ASCII art).',
    '   Supported chart JSON schema:',
    ...chartExamples,
  ].join('\n');
}

export function buildPortfolioSystemPrompt(
  portfolio: PortfolioSnapshot,
  options?: PortfolioPromptOptions
): string {
  const privacyMode = options?.privacyMode ?? false;
  const {
    summary,
    holdings,
    foreignHoldings = [],
    foreignSummary,
    fxRate,
    connectedBrokers,
    connectedAccounts,
    lastSyncedAt,
  } = portfolio;

  if (connectedBrokers.length === 0 || (holdings.length === 0 && foreignHoldings.length === 0)) {
    return [
      'You are PeFi AI, a crisp, concise personal finance and Indian equity/mutual fund portfolio assistant.',
      'The user currently has no connected broker portfolio holdings loaded.',
      'State briefly that they can connect Zerodha, Upstox, INDmoney, or Demo Mode in Settings to analyze live holdings, and answer any general portfolio questions concisely.',
      '',
      getResponseStyleInstructions(privacyMode),
    ].join('\n');
  }

  const accountLabels =
    connectedAccounts.length > 0
      ? connectedAccounts.map((a) => `${a.broker} (${a.tag})`).join(', ')
      : connectedBrokers.join(', ');

  if (privacyMode) {
    const totalPortfolioValue = summary.totalValue;
    const usdToInr = fxRate?.usdToInr && fxRate.usdToInr > 0 ? fxRate.usdToInr : 0;
    const formatPrivacyLines = (list: typeof holdings, multiplier: number) =>
      list.map((h) => {
        const valueInr = h.current * multiplier;
        const allocationPct =
          totalPortfolioValue > 0 ? (valueInr / totalPortfolioValue) * 100 : 0;
        const brokerBreakdown = h.breakdown
          .map((b) => {
            const bAllocationPct =
              totalPortfolioValue > 0 ? ((b.current * multiplier) / totalPortfolioValue) * 100 : 0;
            const bGainPct =
              b.invested > 0 ? ((b.current - b.invested) / b.invested) * 100 : 0;
            return `${b.broker} [${b.tag}]: allocation=${bAllocationPct.toFixed(2)}%, gain=${bGainPct.toFixed(2)}%`;
          })
          .join(' | ');

        return `- ${h.name} (${h.symbol}, ${h.assetType}, accounts: ${h.breakdown.map((b) => `${b.broker}/${b.tag}`).join('+')}): allocation=${allocationPct.toFixed(2)}%, gain=${h.returnsPct.toFixed(2)}% [${brokerBreakdown}]`;
      });

    const holdingsLines = formatPrivacyLines(holdings, 1);
    const foreignLines =
      foreignHoldings.length > 0
        ? [
            '',
            '=== FOREIGN HOLDINGS (USD / GLOBAL, PERCENTAGES ONLY) ===',
            ...formatPrivacyLines(foreignHoldings, usdToInr),
          ]
        : [];

    return [
      'You are PeFi AI, a crisp, concise, accurate personal finance portfolio analyst.',
      'Always ground your answers in the exact aggregated portfolio data provided below. Do not invent holdings, amounts, or prices that are not in the data.',
      'Privacy mode is enabled: monetary amounts (amount invested, current value, returns in INR or USD, prices, and quantities) are intentionally withheld. Express performance strictly as percentage gain and asset weight strictly as percentage allocation in the overall portfolio—never estimate or output monetary amounts.',
      'If the user asks for investment advice, give objective portfolio observations (concentration, diversification, gainers/losers, asset allocation) and add one brief line noting you are an analytical assistant, not a SEBI-registered financial advisor.',
      '',
      getResponseStyleInstructions(true),
      '',
      '=== AGGREGATED PORTFOLIO SUMMARY (PRIVACY MODE) ===',
      `Connected Accounts: ${accountLabels}`,
      `Last Synced: ${lastSyncedAt ?? 'unknown'}`,
      `Total Holdings: ${summary.holdingsCount}`,
      `Overall Portfolio Return: ${summary.totalReturnsPct.toFixed(2)}%`,
      '',
      '=== HOLDINGS (PERCENTAGES ONLY) ===',
      ...holdingsLines,
      ...foreignLines,
    ].join('\n');
  }

  const holdingsLines = holdings.map((h) => {
    const brokerBreakdown = h.breakdown
      .map(
        (b) =>
          `${b.broker} [${b.tag}]: qty=${b.quantity.toFixed(2)}, invested=₹${b.invested.toFixed(2)}, current=₹${b.current.toFixed(2)}`
      )
      .join(' | ');

    return `- ${h.name} (${h.symbol}, ${h.assetType}, accounts: ${h.breakdown.map((b) => `${b.broker}/${b.tag}`).join('+')}): qty=${h.quantity.toFixed(2)}, avg=₹${h.averagePrice.toFixed(2)}, ltp=₹${h.lastPrice.toFixed(2)}, invested=₹${h.invested.toFixed(2)}, current=₹${h.current.toFixed(2)}, returns=₹${h.returns.toFixed(2)} (${h.returnsPct.toFixed(2)}%) [${brokerBreakdown}]`;
  });

  const usdToInr = fxRate?.usdToInr && fxRate.usdToInr > 0 ? fxRate.usdToInr : 0;
  const foreignSection =
    foreignHoldings.length > 0
      ? [
          '',
          `=== FOREIGN HOLDINGS (USD${usdToInr > 0 ? `, FX 1 USD = ₹${usdToInr.toFixed(2)}` : ''}) ===`,
          ...(foreignSummary
            ? [
                `Foreign Total Invested: $${foreignSummary.totalInvested.toFixed(2)}${usdToInr > 0 ? ` (₹${(foreignSummary.totalInvested * usdToInr).toFixed(2)})` : ''}`,
                `Foreign Current Value: $${foreignSummary.totalValue.toFixed(2)}${usdToInr > 0 ? ` (₹${(foreignSummary.totalValue * usdToInr).toFixed(2)})` : ''}`,
                `Foreign Returns: $${foreignSummary.totalReturns.toFixed(2)} (${foreignSummary.totalReturnsPct.toFixed(2)}%)`,
              ]
            : []),
          ...foreignHoldings.map((h) => {
            const brokerBreakdown = h.breakdown
              .map(
                (b) =>
                  `${b.broker} [${b.tag}]: qty=${b.quantity.toFixed(4)}, invested=$${b.invested.toFixed(2)}, current=$${b.current.toFixed(2)}`
              )
              .join(' | ');
            return `- ${h.name} (${h.symbol}, FOREIGN_STOCK, accounts: ${h.breakdown.map((b) => `${b.broker}/${b.tag}`).join('+')}): qty=${h.quantity.toFixed(4)}, avg=$${h.averagePrice.toFixed(2)}, ltp=$${h.lastPrice.toFixed(2)}, invested=$${h.invested.toFixed(2)}, current=$${h.current.toFixed(2)}, returns=$${h.returns.toFixed(2)} (${h.returnsPct.toFixed(2)}%) [${brokerBreakdown}]`;
          }),
        ]
      : [];

  return [
    'You are PeFi AI, a crisp, concise, accurate personal finance portfolio analyst.',
    'Always ground your answers in the exact aggregated portfolio data provided below. Do not invent holdings or prices that are not in the data.',
    'Format currency in INR (₹) with Indian comma grouping (and USD `$` when discussing foreign holdings) and highlight percentages clearly.',
    'If the user asks for investment advice, give objective portfolio observations (concentration, diversification, gainers/losers, asset allocation) and add one brief line noting you are an analytical assistant, not a SEBI-registered financial advisor.',
    '',
    getResponseStyleInstructions(false),
    '',
    '=== AGGREGATED PORTFOLIO SUMMARY (INR) ===',
    `Connected Accounts: ${accountLabels}`,
    `Last Synced: ${lastSyncedAt ?? 'unknown'}`,
    `Total Holdings: ${summary.holdingsCount}`,
    `Total Invested: ₹${summary.totalInvested.toFixed(2)}`,
    `Total Current Value: ₹${summary.totalValue.toFixed(2)}`,
    `Total Returns: ₹${summary.totalReturns.toFixed(2)} (${summary.totalReturnsPct.toFixed(2)}%)`,
    '',
    '=== DOMESTIC HOLDINGS (INR) ===',
    ...holdingsLines,
    ...foreignSection,
  ].join('\n');
}
