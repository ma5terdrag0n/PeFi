import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Info,
  KeyRound,
  Landmark,
  Lock,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router-dom';

type BrokerGuideId = 'zerodha' | 'upstox' | 'indmoney';

const BROKER_GUIDE_STORAGE_KEY = 'pefi-getting-started-broker';

function getInitialBroker(): BrokerGuideId {
  if (typeof window === 'undefined') return 'zerodha';
  try {
    const saved = window.localStorage.getItem(BROKER_GUIDE_STORAGE_KEY);
    if (saved === 'upstox' || saved === 'indmoney') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'zerodha';
}

function getDefaultRedirectUri(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/settings';
  return `${window.location.origin}/settings`;
}

interface CopySnippetProps {
  value: string;
  label?: string;
}

function CopySnippet({ value, label = 'Copy value' }: CopySnippetProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard permission denied
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-300/80 bg-white px-2 py-0.5 align-middle font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
      <code className="truncate">{value}</code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={label}
        title={copied ? 'Copied!' : label}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        {copied ? (
          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <Copy className="h-3 w-3" />
        )}
      </button>
    </span>
  );
}

interface ExternalAnchorProps {
  href: string;
  children: ReactNode;
}

function ExternalAnchor({ href, children }: ExternalAnchorProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-medium text-emerald-700 underline decoration-emerald-500/40 underline-offset-2 transition-colors hover:text-emerald-600 hover:decoration-emerald-500 dark:text-emerald-400 dark:hover:text-emerald-300"
    >
      <span>{children}</span>
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}

interface StepItemProps {
  number: number;
  title: string;
  children: ReactNode;
}

function StepItem({ number, title, children }: StepItemProps) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900">
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="text-sm font-semibold text-slate-900 dark:text-white">{title}</div>
        <div className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{children}</div>
      </div>
    </li>
  );
}

interface InfoPillProps {
  icon: typeof Clock;
  label: string;
  value: string;
}

function InfoPill({ icon: Icon, label, value }: InfoPillProps) {
  return (
    <div className="pefi-inset flex items-start gap-2.5 px-3 py-2.5">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</div>
        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{value}</div>
      </div>
    </div>
  );
}

interface ChecklistProps {
  title: string;
  items: ReadonlyArray<{ field: string; note: string; required?: boolean }>;
}

function CredentialChecklist({ title, items }: ChecklistProps) {
  return (
    <div className="pefi-inset p-4">
      <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
        <span>{title}</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((item) => (
          <div
            key={item.field}
            className="flex items-start justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                {item.field}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.note}</div>
            </div>
            <span
              className={[
                'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium',
                item.required
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
              ].join(' ')}
            >
              {item.required ? 'Required' : 'Optional'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ZerodhaGuide({ redirectUri }: { redirectUri: string }) {
  return (
    <div className="space-y-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
            Zerodha Kite Connect Setup
          </h3>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Syncs your Indian equity holdings and Coin mutual funds. Official docs:{' '}
            <ExternalAnchor href="https://zerodha.com/products/api/">
              zerodha.com/products/api
            </ExternalAnchor>{' '}
            &middot; Developer portal:{' '}
            <ExternalAnchor href="https://developers.kite.trade/">
              developers.kite.trade
            </ExternalAnchor>
          </p>
        </div>

        <Link
          to="/settings"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
        >
          <span>Add in Settings</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <InfoPill icon={Landmark} label="Holdings Synced" value="Equities & Coin MF" />
        <InfoPill icon={Sparkles} label="API Cost" value="Free (Personal tier)" />
        <InfoPill icon={Clock} label="Token Expiry" value="Daily at 6:00 AM IST" />
        <InfoPill icon={ShieldCheck} label="Static IP Needed?" value="No (read-only holdings)" />
      </div>

      <div className="rounded-xl border border-amber-500/30 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Personal (Free) vs. Connect (₹500/mo):</strong> Zerodha&rsquo;s free{' '}
            <strong>Personal</strong> plan includes portfolio holdings, Coin mutual funds, and
            order/GTT endpoints—everything PeFi needs. You only need the paid{' '}
            <strong>Connect</strong> plan if you separately want live WebSocket ticks or historical
            candle data.
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
          Step 1: Create a Kite Connect App
        </h4>
        <ol className="space-y-3.5">
          <StepItem number={1} title="Sign in to the Kite Developer Portal">
            Open{' '}
            <ExternalAnchor href="https://developers.kite.trade/">
              developers.kite.trade
            </ExternalAnchor>{' '}
            and create an account or sign in (recommended: use the email linked to your Zerodha
            trading account).
          </StepItem>
          <StepItem number={2} title="Create a new app & choose Personal (Free)">
            Go to <strong>My Apps &rarr; Create New App</strong>. Select the{' '}
            <strong>Personal (₹0/month)</strong> tier unless you need real-time market feeds for
            other projects.
          </StepItem>
          <StepItem number={3} title="Configure the Redirect URL">
            Enter an app name (e.g. <em>PeFi Portfolio</em>), your Zerodha Client ID, and set the{' '}
            <strong>Redirect URL</strong> to:{' '}
            <CopySnippet value={redirectUri} label="Copy Zerodha Redirect URL" />
          </StepItem>
          <StepItem number={4} title="Copy your API Key & API Secret">
            After saving the app, open it in <strong>My Apps</strong> and copy both your{' '}
            <strong>API Key</strong> and <strong>API Secret</strong>. Keep the API Secret private.
          </StepItem>
        </ol>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
          Step 2: Choose how to connect in PeFi
        </h4>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="pefi-inset flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Option A: Standard OAuth Login
              </span>
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                Simplest
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              In <strong>Settings &rarr; Add Broker API &rarr; Zerodha Kite</strong>, enter a unique{' '}
              <strong>Account Tag</strong> (e.g. <em>Personal</em>), your <strong>API Key</strong>,
              and <strong>API Secret</strong>. Click <strong>Save &amp; Login with Kite</strong>,
              sign in on Zerodha, and you&rsquo;ll be redirected back automatically with an
              encrypted session.
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Click <strong>Re-login</strong> in Settings whenever your daily session expires after
              6:00 AM IST.
            </p>
          </div>

          <div className="pefi-inset flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Option B: Automated TOTP + Password
              </span>
              <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                Auto-refresh
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              To skip daily browser logins, copy your Kite <strong>Base32 TOTP secret</strong> (or{' '}
              <code className="font-mono">otpauth://</code> URI) when setting up External TOTP in
              Kite Account Security. Enter your <strong>API Key</strong>,{' '}
              <strong>API Secret</strong>, <strong>Kite User ID</strong>,{' '}
              <strong>Kite Password</strong>, and <strong>TOTP Secret</strong> in PeFi, then click{' '}
              <strong>Add &amp; Connect (TOTP)</strong>.
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              You can remove the saved TOTP secret &amp; password anytime from the account editor.
            </p>
          </div>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          <strong>Advanced:</strong> Expand{' '}
          <em>Direct Access Token / Request Token (Optional)</em> in the modal to paste a{' '}
          <code className="font-mono">request_token</code> or active{' '}
          <code className="font-mono">access_token</code> manually.
        </p>
      </div>

      <CredentialChecklist
        title="PeFi Modal Fields — Zerodha Kite"
        items={[
          { field: 'Account Tag', note: 'Unique label per broker (e.g. Personal, Dad)', required: true },
          { field: 'API Key', note: 'From Kite Developer Portal → My Apps', required: true },
          { field: 'API Secret', note: 'Required for OAuth & TOTP exchange', required: true },
          { field: 'User ID, Password & TOTP Secret', note: 'Only for automated daily refresh', required: false },
        ]}
      />
    </div>
  );
}

function UpstoxGuide({ redirectUri }: { redirectUri: string }) {
  return (
    <div className="space-y-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
            Upstox API v2 Setup
          </h3>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Syncs your Indian equities, mutual funds, and US holdings (if available on your
            account). Official docs:{' '}
            <ExternalAnchor href="https://upstox.com/developer/api-documentation/api-overview/">
              upstox.com/developer/api-documentation
            </ExternalAnchor>{' '}
            &middot; Console:{' '}
            <ExternalAnchor href="https://account.upstox.com/developer/apps">
              account.upstox.com/developer/apps
            </ExternalAnchor>
          </p>
        </div>

        <Link
          to="/settings"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
        >
          <span>Add in Settings</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <InfoPill icon={Landmark} label="Holdings Synced" value="Equities, MF & US" />
        <InfoPill icon={Sparkles} label="API Cost" value="Free (₹0/month)" />
        <InfoPill icon={Clock} label="Token Expiry" value="Daily at 3:30 AM IST" />
        <InfoPill icon={ShieldCheck} label="Static IP Needed?" value="No for OAuth/TOTP" />
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
          Step 1: Create an Upstox Developer App
        </h4>
        <ol className="space-y-3.5">
          <StepItem number={1} title="Open the Upstox Developer Console">
            Sign in at{' '}
            <ExternalAnchor href="https://account.upstox.com/developer/apps">
              account.upstox.com/developer/apps
            </ExternalAnchor>{' '}
            using your regular Upstox trading credentials.
          </StepItem>
          <StepItem number={2} title="Create a new API v2 app">
            Under <strong>My Apps</strong>, click <strong>Create New App</strong> and give it a
            descriptive name (e.g. <em>PeFi Portfolio</em>).
          </StepItem>
          <StepItem number={3} title="Set your Redirect URI">
            Set the <strong>Redirect URI</strong> to match PeFi exactly:{' '}
            <CopySnippet value={redirectUri} label="Copy Upstox Redirect URI" />
          </StepItem>
          <StepItem number={4} title="Copy your API Key & API Secret">
            Once created, copy your <strong>API Key (Client ID)</strong> and{' '}
            <strong>API Secret (Client Secret)</strong>. Keep the secret strictly confidential.
          </StepItem>
        </ol>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
          Step 2: Choose how to connect in PeFi
        </h4>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="pefi-inset flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Option A: Standard OAuth
              </span>
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                Simplest
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              In <strong>Settings &rarr; Add Broker API &rarr; Upstox API v2</strong>, enter your{' '}
              <strong>Account Tag</strong>, <strong>API Key</strong>, <strong>API Secret</strong>,
              and <strong>Redirect URI</strong>. Click <strong>Save &amp; Login with Upstox</strong>{' '}
              to authorize via Upstox&rsquo;s OAuth screen.
            </p>
          </div>

          <div className="pefi-inset flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Option B: Automated TOTP
              </span>
              <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                Auto-refresh
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Enable TOTP in your Upstox security settings and save the{' '}
              <strong>Base32 secret</strong> (or <code className="font-mono">otpauth://</code> URI).
              In PeFi, enter your <strong>API Key</strong>, <strong>Redirect URI</strong>,{' '}
              <strong>TOTP Secret</strong>, and <strong>6-digit Login PIN</strong>. API Secret is
              optional when using TOTP.
            </p>
          </div>

          <div className="pefi-inset flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Option C: Direct / Analytics Token
              </span>
              <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                1-yr option
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Expand <em>Direct Access Token / Auth Code</em> in the modal to paste an auth{' '}
              <code className="font-mono">code</code> or an <strong>Analytics Token</strong> (1-year
              read-only token generated from the <strong>Analytics</strong> tab in the Developer
              Console).
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[11px] leading-relaxed text-slate-600 dark:border-slate-700/80 dark:bg-slate-950/60 dark:text-slate-400">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <div>
              <strong>Note on Analytics Token:</strong> Upstox&rsquo;s 1-year read-only Analytics
              Token may require a whitelisted <strong>Static IP</strong> for account-specific
              endpoints like portfolio &amp; mutual funds. If you run PeFi locally on a dynamic home
              IP, use <strong>Option A (OAuth)</strong> or <strong>Option B (TOTP)</strong> instead.
            </div>
          </div>
        </div>
      </div>

      <CredentialChecklist
        title="PeFi Modal Fields — Upstox API v2"
        items={[
          { field: 'Account Tag', note: 'Unique label per broker (e.g. Personal, Mom)', required: true },
          { field: 'API Key (Client ID)', note: 'From Upstox Developer Console → My Apps', required: true },
          { field: 'API Secret (Client Secret)', note: 'Required for OAuth; optional for TOTP', required: false },
          { field: 'Redirect URI', note: `Set to ${redirectUri}`, required: true },
          { field: 'TOTP Secret & 6-digit PIN', note: 'Only for automated daily token refresh', required: false },
          { field: 'Direct Access Token / Auth Code', note: 'Paste manually under Advanced section', required: false },
        ]}
      />
    </div>
  );
}

function IndmoneyGuide() {
  return (
    <div className="space-y-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
            INDmoney (INDstocks API) Setup
          </h3>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            A single token syncs both your Indian INDstocks holdings and US / Global stocks (with
            automatic USD/INR conversion). Official docs:{' '}
            <ExternalAnchor href="https://api-docs.indstocks.com/">
              api-docs.indstocks.com
            </ExternalAnchor>{' '}
            &middot; Token dashboard:{' '}
            <ExternalAnchor href="https://indstocks.com/app/api-trading/access-tokens">
              indstocks.com/app/api-trading/access-tokens
            </ExternalAnchor>
          </p>
        </div>

        <Link
          to="/settings"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
        >
          <span>Add in Settings</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <InfoPill icon={Globe} label="Holdings Synced" value="Indian & US Stocks" />
        <InfoPill icon={Sparkles} label="API Cost" value="Free (₹0/month)" />
        <InfoPill icon={Clock} label="Token Expiry" value="Daily at 7:00 AM IST" />
        <InfoPill icon={ShieldCheck} label="Static IP Needed?" value="No (read-only holdings)" />
      </div>

      <div className="rounded-xl border border-sky-500/30 bg-sky-50/80 px-4 py-3 text-xs leading-relaxed text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
          <div>
            <strong>No app creation or Redirect URL needed:</strong> INDstocks issues tokens
            directly from your account dashboard. Generating a new token invalidates any previous
            one, and the same token covers both <strong>Indian</strong> and{' '}
            <strong>US (Global)</strong> stocks.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="pefi-inset space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
              Option A: Automated TOTP Login
            </h4>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              Recommended
            </span>
          </div>
          <ol className="space-y-3">
            <StepItem number={1} title="Open the Access Tokens page">
              Log in to INDstocks and visit{' '}
              <ExternalAnchor href="https://indstocks.com/app/api-trading/access-tokens">
                indstocks.com/app/api-trading/access-tokens
              </ExternalAnchor>
              .
            </StepItem>
            <StepItem number={2} title="Click Setup TOTP & save the secret">
              Scan the QR code with your authenticator app, and copy the{' '}
              <strong>Base32 TOTP secret key</strong> (or <code className="font-mono">otpauth://</code>{' '}
              URI) <em>before</em> completing setup.
            </StepItem>
            <StepItem number={3} title="Verify & copy your Client ID">
              Enter a 6-digit code from your authenticator app to confirm. The page will then show
              your <strong>Client ID</strong> (sent as <code className="font-mono">x-api-key</code>).
            </StepItem>
            <StepItem number={4} title="Connect in PeFi Settings">
              Go to <strong>Settings &rarr; Add Broker API &rarr; INDmoney</strong>, enter your{' '}
              <strong>Account Tag</strong>, <strong>Client ID (x-api-key)</strong>,{' '}
              <strong>Account MPIN</strong>, and <strong>TOTP Secret (Base32)</strong>, then click{' '}
              <strong>Add &amp; Connect (TOTP)</strong>.
            </StepItem>
          </ol>
        </div>

        <div className="pefi-inset space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
              Option B: Manual Access Token
            </h4>
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Quick test
            </span>
          </div>
          <ol className="space-y-3">
            <StepItem number={1} title="Open the Access Tokens page">
              Sign in at{' '}
              <ExternalAnchor href="https://indstocks.com/app/api-trading/access-tokens">
                indstocks.com/app/api-trading/access-tokens
              </ExternalAnchor>
              .
            </StepItem>
            <StepItem number={2} title="Generate & copy the token">
              Click <strong>Generate Access Token</strong> (or <em>Claim Your API Access</em>) and
              copy the token string.
            </StepItem>
            <StepItem number={3} title="Paste into PeFi Settings">
              Open <strong>Settings &rarr; Add Broker API &rarr; INDmoney</strong>, enter a unique{' '}
              <strong>Account Tag</strong>, and paste it into <strong>Direct Access Token</strong>.
            </StepItem>
          </ol>
          <p className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
            Manual tokens expire daily at <strong>07:00 AM IST</strong>. You&rsquo;ll need to
            generate a fresh token and update it in Settings unless you configure Option A (TOTP).
          </p>
        </div>
      </div>

      <CredentialChecklist
        title="PeFi Modal Fields — INDmoney"
        items={[
          { field: 'Account Tag', note: 'Unique label per broker (e.g. Personal)', required: true },
          { field: 'Client ID (x-api-key)', note: 'Shown after TOTP setup (Option A)', required: false },
          { field: 'Account MPIN', note: 'Your INDmoney MPIN (Option A)', required: false },
          { field: 'TOTP Secret (Base32)', note: 'From QR setup or otpauth:// URI (Option A)', required: false },
          { field: 'Direct Access Token', note: 'Use instead of TOTP if pasting manually (Option B)', required: false },
        ]}
      />
    </div>
  );
}

const BROKER_TABS: ReadonlyArray<{
  id: BrokerGuideId;
  label: string;
  badge: string;
  accentClass: string;
  iconClass: string;
  icon: typeof TrendingUp;
}> = [
  {
    id: 'zerodha',
    label: 'Zerodha Kite',
    badge: 'Free tier',
    accentClass: 'border-t-amber-500 dark:border-t-amber-400',
    iconClass: 'text-amber-600 dark:text-amber-400',
    icon: TrendingUp,
  },
  {
    id: 'upstox',
    label: 'Upstox',
    badge: 'Free API',
    accentClass: 'border-t-indigo-500 dark:border-t-indigo-400',
    iconClass: 'text-indigo-600 dark:text-indigo-400',
    icon: Landmark,
  },
  {
    id: 'indmoney',
    label: 'INDmoney',
    badge: 'IN + US',
    accentClass: 'border-t-sky-500 dark:border-t-sky-400',
    iconClass: 'text-sky-600 dark:text-sky-400',
    icon: Globe,
  },
];

export function GettingStartedPage() {
  const [activeBroker, setActiveBroker] = useState<BrokerGuideId>(getInitialBroker);
  const redirectUri = getDefaultRedirectUri();

  useEffect(() => {
    try {
      window.localStorage.setItem(BROKER_GUIDE_STORAGE_KEY, activeBroker);
    } catch {
      // Ignore storage errors
    }
  }, [activeBroker]);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = BROKER_TABS.findIndex((t) => t.id === activeBroker);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveBroker(BROKER_TABS[(currentIndex + 1) % BROKER_TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveBroker(
        BROKER_TABS[(currentIndex - 1 + BROKER_TABS.length) % BROKER_TABS.length].id
      );
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-20 sm:p-6 sm:pb-20 md:pb-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-300/80 pb-4 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Getting Started
          </h1>
          <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Step-by-step guide to creating API credentials for Zerodha, Upstox, INDmoney, and
            Google Gemini so you can track your portfolio and chat with the AI analyst.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/"
            className="pefi-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
          >
            <span>Open Portfolio</span>
          </Link>
          <Link
            to="/settings"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Go to Settings</span>
          </Link>
        </div>
      </header>

      {/* Before you start highlights */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Setup overview">
        <div className="pefi-card flex items-start gap-3 p-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
            <Lock className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
              Local &amp; Encrypted
            </h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              All tokens, TOTP secrets, and API keys are encrypted with AES-256-GCM on your Node
              backend and never sent to the browser.
            </p>
          </div>
        </div>

        <div className="pefi-card flex items-start gap-3 p-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
              Read-Only Access
            </h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              PeFi only reads holdings &amp; quotes—it never places orders. Static IP whitelisting
              is not needed for standard setup.
            </p>
          </div>
        </div>

        <div className="pefi-card flex items-start gap-3 p-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
            <KeyRound className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-white">
              Your Redirect URL
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Use this in Zerodha &amp; Upstox apps:
            </p>
            <CopySnippet value={redirectUri} label="Copy PeFi Redirect URL" />
          </div>
        </div>
      </section>

      {/* Section 1: Broker selector with browser-style tabs matching HoldingsTabbedSection */}
      <section aria-labelledby="broker-setup-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h2
              id="broker-setup-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              1. Set Up Your Broker API Token
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Select your broker to view only its instructions
          </span>
        </div>

        <div className="pefi-card flex flex-col overflow-hidden">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-slate-200 bg-slate-100/90 px-4 pt-2.5 sm:px-5 dark:border-slate-700/80 dark:bg-slate-950/75">
            <span className="pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Broker
            </span>
            <div
              role="tablist"
              aria-label="Broker setup guide tabs"
              className="flex flex-wrap items-end gap-1.5"
            >
              {BROKER_TABS.map((tab) => {
                const isActive = activeBroker === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    id={`broker-guide-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-controls={`broker-guide-panel-${tab.id}`}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => setActiveBroker(tab.id)}
                    onKeyDown={handleTabKeyDown}
                    className={[
                      'relative inline-flex shrink-0 items-center gap-2 rounded-t-xl px-4 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40',
                      isActive
                        ? `-mb-px border border-b-0 border-slate-200 border-t-2 ${tab.accentClass} bg-white py-2.5 font-semibold text-slate-900 dark:border-slate-700/80 dark:bg-slate-900 dark:text-white`
                        : 'border border-transparent py-2 font-medium text-slate-600 hover:bg-slate-200/75 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200',
                    ].join(' ')}
                  >
                    <Icon
                      className={[
                        'h-3.5 w-3.5 shrink-0',
                        isActive ? tab.iconClass : 'opacity-70',
                      ].join(' ')}
                    />
                    <span>{tab.label}</span>
                    <span
                      className={[
                        'rounded-full px-1.5 py-0.5 text-[10px] leading-none',
                        isActive
                          ? 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                          : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800/80 dark:text-slate-400',
                      ].join(' ')}
                    >
                      {tab.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            id={`broker-guide-panel-${activeBroker}`}
            role="tabpanel"
            aria-labelledby={`broker-guide-tab-${activeBroker}`}
          >
            {activeBroker === 'zerodha' && <ZerodhaGuide redirectUri={redirectUri} />}
            {activeBroker === 'upstox' && <UpstoxGuide redirectUri={redirectUri} />}
            {activeBroker === 'indmoney' && <IndmoneyGuide />}
          </div>
        </div>
      </section>

      {/* Section 2: Google Gemini AI Token */}
      <section aria-labelledby="gemini-setup-heading" className="space-y-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h2
            id="gemini-setup-heading"
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            2. Set Up Your Google Gemini AI Token
          </h2>
        </div>

        <div className="pefi-card overflow-hidden">
          <div className="pefi-card-header flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Google AI Studio API Key
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Powers the Portfolio AI Agent for concentration checks, comparisons, and inline
                charts.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-500/25 dark:bg-indigo-500/15 dark:text-indigo-300">
              <Sparkles className="h-3 w-3" />
              Free tier available
            </span>
          </div>

          <div className="space-y-5 p-5 sm:p-6">
            <ol className="space-y-3.5">
              <StepItem number={1} title="Open Google AI Studio">
                Go to{' '}
                <ExternalAnchor href="https://aistudio.google.com/">
                  aistudio.google.com
                </ExternalAnchor>{' '}
                and sign in with your Google account. Accept the Terms of Service if prompted.
              </StepItem>
              <StepItem number={2} title="Create a Gemini API Key">
                Open the <strong>API keys</strong> page and click <strong>Create API key</strong>.
                Use the default project or pick a Google Cloud project, then copy the generated key.
              </StepItem>
              <StepItem number={3} title="Add the key in PeFi Settings">
                Open <Link to="/settings" className="font-medium text-emerald-700 underline underline-offset-2 dark:text-emerald-400">Settings &rarr; LLM Agent Configuration</Link>.
                Keep Provider as <strong>Google Gemini</strong>, choose a model (recommended:{' '}
                <code className="font-mono">gemini-2.5-flash</code> for fast answers or{' '}
                <code className="font-mono">gemini-2.5-pro</code> for deeper analysis), and paste
                your key into <strong>API Token</strong>.
              </StepItem>
              <StepItem number={4} title="Test & save">
                Click <strong>Test Connection</strong> to verify the key works, then click{' '}
                <strong>Save LLM Settings</strong>. Your key is encrypted at rest and never exposed
                to the browser.
              </StepItem>
            </ol>

            <div className="rounded-xl border border-indigo-500/25 bg-indigo-50/70 px-4 py-3 text-xs leading-relaxed text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <strong>AI Privacy Mode:</strong> Inside the AI Agent pane on the Portfolio page,
                  you can toggle Privacy Mode anytime. When enabled, PeFi strips absolute rupee
                  amounts and share quantities before calling Gemini—sending only allocation and
                  return percentages.
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-700/80">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reference docs:{' '}
                <ExternalAnchor href="https://ai.google.dev/">ai.google.dev</ExternalAnchor>
              </p>
              <Link
                to="/settings"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                <span>Configure Gemini in Settings</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Try without live keys / multi-account tip */}
      <section className="pefi-card flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Want to explore first or add family accounts?
            </h3>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Enable <strong>Demo Portfolio</strong> in Settings to test charts, tag filters, and
              the AI assistant with sample holdings—no tokens needed. When adding real accounts,
              assign unique tags (like <em>Personal</em>, <em>Dad</em>, or <em>Joint</em>) to slice
              your combined net worth per account.
            </p>
          </div>
        </div>

        <Link
          to="/settings"
          className="pefi-btn-secondary inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
        >
          <span>Open Settings</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </section>
    </div>
  );
}
