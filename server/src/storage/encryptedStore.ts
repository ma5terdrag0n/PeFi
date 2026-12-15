import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  PersistedStoreData,
  StoredBrokerAccount,
} from '../types/index.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

interface EncryptedEnvelope {
  v: number;
  iv: string;
  tag: string;
  ciphertext: string;
}

const DEFAULT_DATA: PersistedStoreData = {
  version: 2,
  brokerAccounts: [],
};

export function normalizeStoreData(raw: Partial<PersistedStoreData>): PersistedStoreData {
  const accounts: StoredBrokerAccount[] = Array.isArray(raw.brokerAccounts)
    ? raw.brokerAccounts.map((acct) => ({
        ...acct,
        tag: acct.tag?.trim() || 'Default',
        enabled: acct.enabled ?? true,
      }))
    : [];

  let demo = raw.demo;

  // Migrate v1 single-account `brokers` map into `brokerAccounts`
  if (accounts.length === 0 && raw.brokers) {
    if (raw.brokers.zerodha) {
      const z = raw.brokers.zerodha;
      accounts.push({
        ...z,
        id: z.id || 'zerodha-default',
        broker: 'zerodha',
        tag: z.tag?.trim() || 'Default',
        enabled: z.enabled ?? true,
      });
    }
    if (raw.brokers.upstox) {
      const u = raw.brokers.upstox;
      accounts.push({
        ...u,
        id: u.id || 'upstox-default',
        broker: 'upstox',
        tag: u.tag?.trim() || 'Default',
        enabled: u.enabled ?? true,
      });
    }
    if (raw.brokers.indmoney) {
      const im = raw.brokers.indmoney;
      accounts.push({
        ...im,
        id: im.id || 'indmoney-default',
        broker: 'indmoney',
        tag: im.tag?.trim() || 'Default',
        enabled: im.enabled ?? true,
      });
    }
    if (!demo && raw.brokers.demo) {
      demo = raw.brokers.demo;
    }
  }

  return {
    version: 2,
    brokerAccounts: accounts,
    demo,
    pendingOAuth: raw.pendingOAuth,
    llm: raw.llm,
    fxCache: raw.fxCache,
    portfolioCache: raw.portfolioCache,
    accountHoldingsCache: raw.accountHoldingsCache,
    chatSessions: Array.isArray(raw.chatSessions) ? raw.chatSessions : undefined,
  };
}

export function maskSecret(value?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

export class EncryptedStore {
  private readonly dataDir: string;
  private readonly storePath: string;
  private readonly keyPath: string;
  private cachedKey: Buffer | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir?: string) {
    this.dataDir = dataDir ?? path.resolve(process.cwd(), 'data');
    this.storePath = path.join(this.dataDir, 'store.enc.json');
    this.keyPath = path.join(this.dataDir, '.master.key');
  }

  private async ensureKey(): Promise<Buffer> {
    if (this.cachedKey) return this.cachedKey;

    const envKey = process.env.PEFI_ENCRYPTION_KEY?.trim();
    if (envKey) {
      this.cachedKey = crypto.createHash('sha256').update(envKey).digest();
      return this.cachedKey;
    }

    await fs.mkdir(this.dataDir, { recursive: true });

    try {
      const existing = await fs.readFile(this.keyPath, 'utf8');
      const parsed = Buffer.from(existing.trim(), 'hex');
      if (parsed.length === 32) {
        this.cachedKey = parsed;
        return this.cachedKey;
      }
    } catch {
      // Key does not exist yet; generate a new random 256-bit key below.
    }

    const generated = crypto.randomBytes(32);
    await fs.writeFile(this.keyPath, generated.toString('hex'), {
      encoding: 'utf8',
      mode: 0o600,
    });
    this.cachedKey = generated;
    return this.cachedKey;
  }

  private encrypt(data: PersistedStoreData, key: Buffer): EncryptedEnvelope {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    const plaintext = JSON.stringify(data);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
      v: 1,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
    };
  }

  private decrypt(envelope: EncryptedEnvelope, key: Buffer): PersistedStoreData {
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8')) as PersistedStoreData;
  }

  async read(): Promise<PersistedStoreData> {
    const key = await this.ensureKey();
    try {
      const raw = await fs.readFile(this.storePath, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedEnvelope;
      return normalizeStoreData(this.decrypt(envelope, key));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return structuredClone(DEFAULT_DATA);
      }
      throw new Error(
        `Failed to read encrypted store (${this.storePath}): ${(err as Error).message}`
      );
    }
  }

  async write(data: PersistedStoreData): Promise<void> {
    const normalized = normalizeStoreData(data);
    const task = this.writeQueue.then(async () => {
      const key = await this.ensureKey();
      await fs.mkdir(this.dataDir, { recursive: true });
      const envelope = this.encrypt(normalized, key);
      const tmpPath = `${this.storePath}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(envelope, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      await fs.rename(tmpPath, this.storePath);
    });
    this.writeQueue = task.catch(() => {});
    return task;
  }

  async update(
    mutator: (current: PersistedStoreData) => PersistedStoreData | Promise<PersistedStoreData>
  ): Promise<PersistedStoreData> {
    const current = await this.read();
    const next = await mutator(current);
    await this.write(next);
    return next;
  }
}
