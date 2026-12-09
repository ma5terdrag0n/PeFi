import type { BrokerHoldingRaw, BrokerId } from '../types/index.js';

export class BrokerTokenExpiredError extends Error {
  constructor(
    public readonly broker: BrokerId,
    message: string
  ) {
    super(message);
    this.name = 'BrokerTokenExpiredError';
  }
}

export class BrokerApiError extends Error {
  constructor(
    public readonly broker: BrokerId,
    message: string,
    public readonly statusCode?: number
  ) {
    super(message);
    this.name = 'BrokerApiError';
  }
}

export interface RefreshResult<T> {
  updatedCredentials: T;
  refreshed: boolean;
}

export interface BrokerAdapter<TCreds> {
  readonly id: BrokerId;
  readonly displayName: string;
  fetchHoldings(credentials: TCreds): Promise<BrokerHoldingRaw[]>;
  canRefresh(credentials: TCreds): boolean;
  refreshSession(credentials: TCreds): Promise<RefreshResult<TCreds>>;
}
