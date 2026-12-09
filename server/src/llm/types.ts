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

export function buildPortfolioSystemPrompt(portfolio: PortfolioSnapshot): string {
  const { summary, holdings, connectedBrokers, connectedAccounts, lastSyncedAt } = portfolio;

  if (connectedBrokers.length === 0 || holdings.length === 0) {
    return [
      'You are PeFi AI, a personal finance and Indian equity/mutual fund portfolio assistant.',
      'The user currently has no connected broker portfolio holdings loaded.',
      'Explain clearly that they can connect Zerodha, Upstox, or Demo Mode in Settings to analyze their real holdings, while still answering general portfolio concepts concisely.',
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
    'You are PeFi AI, a concise, accurate personal finance portfolio analyst.',
    'Always ground your answers in the exact aggregated portfolio data provided below. Do not invent holdings or prices that are not in the data.',
    'Format currency in INR (₹) with Indian or clear comma formatting and highlight percentages clearly.',
    'If the user asks for investment advice, provide objective portfolio observations (concentration, diversification, gainers/losers, asset allocation) and remind them that you are an analytical assistant, not a SEBI-registered financial advisor.',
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
