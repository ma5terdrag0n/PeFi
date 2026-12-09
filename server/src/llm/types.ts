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

const RESPONSE_STYLE_AND_FORMAT_INSTRUCTIONS = [
  '=== RESPONSE STYLE & FORMATTING RULES ===',
  '1. Crisp & concise: Lead directly with the key takeaway or headline numbers in 1-2 short sentences. Avoid filler, throat-clearing, or repeating the user question. Prefer compact bullets or tables over prose paragraphs unless the user asks for a deep dive.',
  '2. Explicit Markdown: Always format your response using valid GitHub-Flavored Markdown (GFM):',
  '   - Use **bold** for key totals, percentages, and holding names.',
  '   - Use `-` bullet lists for key observations and `###` headings only to separate distinct sections.',
  '   - Use compact Markdown tables (`| Col | Col |`) when comparing 3 or more holdings, brokers, or tags.',
  '   - Use inline `code` for ticker symbols or account tags when helpful.',
  '3. Visuals & charts: Whenever the user asks for a chart/visual, OR when a visual meaningfully clarifies allocations, top gainers/losers, broker/tag breakdowns, or comparisons, include a fenced ```chart code block containing STRICT valid JSON (no comments, no trailing commas, no raw SVG/HTML, no ASCII art).',
  '   Supported chart JSON schema:',
  '   - Single series (`pie`, `donut`, `bar`, `horizontal_bar`, `line`):',
  '     {"type":"donut","title":"Asset Allocation","valueType":"currency","data":[{"label":"Stocks","value":120000},{"label":"Mutual Funds","value":85000}]}',
  '   - Multi-series (`bar`, `horizontal_bar`, `line`, e.g. Invested vs Current):',
  '     {"type":"bar","title":"Invested vs Current by Tag","valueType":"currency","categories":["Personal","Dad"],"series":[{"name":"Invested","data":[100000,50000]},{"name":"Current","data":[125000,58000]}]}',
  '   - `valueType` must be `"currency"`, `"percent"`, or `"number"`. Keep labels short (<= 18 chars) and limit to at most 8 items (group smaller items into `"Other"` if needed). Only plot exact values present in or directly computed from the portfolio data.',
].join('\n');

export function buildPortfolioSystemPrompt(portfolio: PortfolioSnapshot): string {
  const { summary, holdings, connectedBrokers, connectedAccounts, lastSyncedAt } = portfolio;

  if (connectedBrokers.length === 0 || holdings.length === 0) {
    return [
      'You are PeFi AI, a crisp, concise personal finance and Indian equity/mutual fund portfolio assistant.',
      'The user currently has no connected broker portfolio holdings loaded.',
      'State briefly that they can connect Zerodha, Upstox, or Demo Mode in Settings to analyze live holdings, and answer any general portfolio questions concisely.',
      '',
      RESPONSE_STYLE_AND_FORMAT_INSTRUCTIONS,
    ].join('\n');
  }

  const accountLabels =
    connectedAccounts.length > 0
      ? connectedAccounts.map((a) => `${a.broker} (${a.tag})`).join(', ')
      : connectedBrokers.join(', ');

  const holdingsLines = holdings.map((h) => {
    const brokerBreakdown = h.breakdown
      .map(
        (b) =>
          `${b.broker} [${b.tag}]: qty=${b.quantity.toFixed(2)}, invested=₹${b.invested.toFixed(2)}, current=₹${b.current.toFixed(2)}`
      )
      .join(' | ');

    return `- ${h.name} (${h.symbol}, ${h.assetType}, accounts: ${h.breakdown.map((b) => `${b.broker}/${b.tag}`).join('+')}): qty=${h.quantity.toFixed(2)}, avg=₹${h.averagePrice.toFixed(2)}, ltp=₹${h.lastPrice.toFixed(2)}, invested=₹${h.invested.toFixed(2)}, current=₹${h.current.toFixed(2)}, returns=₹${h.returns.toFixed(2)} (${h.returnsPct.toFixed(2)}%) [${brokerBreakdown}]`;
  });

  return [
    'You are PeFi AI, a crisp, concise, accurate personal finance portfolio analyst.',
    'Always ground your answers in the exact aggregated portfolio data provided below. Do not invent holdings or prices that are not in the data.',
    'Format currency in INR (₹) with Indian comma grouping and highlight percentages clearly.',
    'If the user asks for investment advice, give objective portfolio observations (concentration, diversification, gainers/losers, asset allocation) and add one brief line noting you are an analytical assistant, not a SEBI-registered financial advisor.',
    '',
    RESPONSE_STYLE_AND_FORMAT_INSTRUCTIONS,
    '',
    '=== AGGREGATED PORTFOLIO SUMMARY ===',
    `Connected Accounts: ${accountLabels}`,
    `Last Synced: ${lastSyncedAt ?? 'unknown'}`,
    `Total Holdings: ${summary.holdingsCount}`,
    `Total Invested: ₹${summary.totalInvested.toFixed(2)}`,
    `Total Current Value: ₹${summary.totalValue.toFixed(2)}`,
    `Total Returns: ₹${summary.totalReturns.toFixed(2)} (${summary.totalReturnsPct.toFixed(2)}%)`,
    '',
    '=== HOLDINGS ===',
    ...holdingsLines,
  ].join('\n');
}
