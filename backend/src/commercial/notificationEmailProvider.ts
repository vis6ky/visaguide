import crypto from 'node:crypto';
import type { NotificationCategory } from '@visaguide/shared-types';

export interface NotificationEmailMessage {
  notificationId: string;
  userId: string;
  toEmail: string;
  category: NotificationCategory;
  subject: string;
  textBody: string;
  htmlBody: string;
  unsubscribeUrl: string | null;
}

export interface NotificationEmailSendResult {
  status: 'sent' | 'failed' | 'unconfigured';
  providerName: string;
  providerMessageId: string | null;
  error: string | null;
}

export interface NotificationEmailProviderStatus {
  configured: boolean;
  providerName: string;
  detail: string;
}

export interface NotificationEmailProvider {
  readonly providerName: string;
  isConfigured(): boolean;
  getStatusSummary(): NotificationEmailProviderStatus;
  sendEmail(message: NotificationEmailMessage): Promise<NotificationEmailSendResult>;
}

/**
 * Default provider when no external email relay is configured in runtime environment.
 * Never fabricates "sent" deliveries; in-app notifications continue operating normally.
 */
export class NoopUnconfiguredEmailProvider implements NotificationEmailProvider {
  public readonly providerName = 'unconfigured';

  public isConfigured(): boolean {
    return false;
  }

  public getStatusSummary(): NotificationEmailProviderStatus {
    return {
      configured: false,
      providerName: this.providerName,
      detail:
        'No external email relay configured (set NOTIFICATION_EMAIL_PROVIDER=webhook, NOTIFICATION_EMAIL_WEBHOOK_URL, and NOTIFICATION_EMAIL_FROM to enable outbound email). In-app notifications remain active.',
    };
  }

  public async sendEmail(): Promise<NotificationEmailSendResult> {
    return {
      status: 'unconfigured',
      providerName: this.providerName,
      providerMessageId: null,
      error: 'Email delivery provider is not configured in this environment.',
    };
  }
}

export interface WebhookNotificationEmailProviderOptions {
  webhookUrl: string;
  fromAddress: string;
  apiKey?: string | null;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

/**
 * Provider-independent HTTP webhook email adapter.
 * Relays strictly transactional notifications to an operator-configured email gateway without paid vendor lock-in.
 */
export class WebhookNotificationEmailProvider implements NotificationEmailProvider {
  public readonly providerName = 'webhook';
  private readonly webhookUrl: string;
  private readonly fromAddress: string;
  private readonly apiKey: string | null;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;

  constructor(options: WebhookNotificationEmailProviderOptions) {
    this.webhookUrl = options.webhookUrl;
    this.fromAddress = options.fromAddress;
    this.apiKey = options.apiKey ?? null;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.fetcher = options.fetcher ?? fetch;
  }

  public isConfigured(): boolean {
    return Boolean(this.webhookUrl && this.fromAddress);
  }

  public getStatusSummary(): NotificationEmailProviderStatus {
    let hostLabel = 'configured-endpoint';
    try {
      hostLabel = new URL(this.webhookUrl).host;
    } catch {
      hostLabel = 'invalid-url';
    }
    return {
      configured: this.isConfigured(),
      providerName: this.providerName,
      detail: `Transactional HTTP webhook email relay configured for ${hostLabel} (from ${this.fromAddress}).`,
    };
  }

  public async sendEmail(message: NotificationEmailMessage): Promise<NotificationEmailSendResult> {
    if (!this.isConfigured()) {
      return {
        status: 'unconfigured',
        providerName: this.providerName,
        providerMessageId: null,
        error: 'Webhook email provider configuration incomplete.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (this.apiKey) {
        headers.Authorization = `Bearer ${this.apiKey}`;
      }
      if (message.unsubscribeUrl) {
        headers['List-Unsubscribe'] = `<${message.unsubscribeUrl}>`;
        headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
      }

      const response = await this.fetcher(this.webhookUrl, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          from: this.fromAddress,
          to: message.toEmail,
          subject: message.subject,
          text: message.textBody,
          html: message.htmlBody,
          category: message.category,
          notificationId: message.notificationId,
          unsubscribeUrl: message.unsubscribeUrl,
        }),
      });

      if (!response.ok) {
        return {
          status: 'failed',
          providerName: this.providerName,
          providerMessageId: null,
          error: `Email relay responded with HTTP ${response.status}.`,
        };
      }

      let messageId: string | null = null;
      try {
        const json = (await response.json()) as { messageId?: unknown; id?: unknown };
        if (typeof json.messageId === 'string') messageId = json.messageId;
        else if (typeof json.id === 'string') messageId = json.id;
      } catch {
        messageId = null;
      }

      return {
        status: 'sent',
        providerName: this.providerName,
        providerMessageId: messageId ?? `wh_${crypto.randomUUID()}`,
        error: null,
      };
    } catch (err) {
      return {
        status: 'failed',
        providerName: this.providerName,
        providerMessageId: null,
        error: err instanceof Error ? err.message : 'Email delivery request failed.',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createNotificationEmailProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env
): NotificationEmailProvider {
  const mode = (env.NOTIFICATION_EMAIL_PROVIDER ?? '').trim().toLowerCase();
  const webhookUrl = (env.NOTIFICATION_EMAIL_WEBHOOK_URL ?? '').trim();
  const fromAddress = (env.NOTIFICATION_EMAIL_FROM ?? '').trim();
  const apiKey = (env.NOTIFICATION_EMAIL_API_KEY ?? '').trim() || null;

  if (mode === 'webhook' && webhookUrl && fromAddress) {
    return new WebhookNotificationEmailProvider({
      webhookUrl,
      fromAddress,
      apiKey,
    });
  }
  return new NoopUnconfiguredEmailProvider();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildTransactionalNotificationEmail(input: {
  notificationId: string;
  userId: string;
  toEmail: string;
  category: NotificationCategory;
  title: string;
  message: string;
  sourceAuthority?: string | null;
  sourceUrl?: string | null;
  disclaimer?: string | null;
  unsubscribeUrl?: string | null;
}): NotificationEmailMessage {
  const disclaimerText =
    input.disclaimer ??
    'Visa and entry rules can change without advance notice. Confirm official requirements directly with government or consular authorities before travelling.';

  const lines: string[] = [
    input.title,
    '',
    input.message,
  ];
  if (input.sourceAuthority || input.sourceUrl) {
    lines.push('');
    lines.push(
      `Official Source: ${input.sourceAuthority ?? 'Authoritative reference'}${input.sourceUrl ? ` (${input.sourceUrl})` : ''}`
    );
  }
  lines.push('');
  lines.push(`Notice: ${disclaimerText}`);
  if (input.unsubscribeUrl) {
    lines.push('');
    lines.push(`Unsubscribe from email alerts: ${input.unsubscribeUrl}`);
  }

  const textBody = lines.join('\n');

  const safeTitle = escapeHtml(input.title);
  const safeMessage = escapeHtml(input.message);
  const safeDisclaimer = escapeHtml(disclaimerText);
  const safeSource =
    input.sourceUrl && /^https:\/\//i.test(input.sourceUrl)
      ? `<p style="margin:12px 0;font-size:13px;color:#334155;">Official source: <a href="${escapeHtml(input.sourceUrl)}">${escapeHtml(input.sourceAuthority ?? input.sourceUrl)}</a></p>`
      : '';
  const safeUnsubscribe =
    input.unsubscribeUrl
      ? `<p style="margin:16px 0 0;font-size:12px;color:#64748b;">Manage preferences or <a href="${escapeHtml(input.unsubscribeUrl)}">unsubscribe from email alerts</a>.</p>`
      : '';

  const htmlBody = [
    '<div style="font-family:Inter,Arial,sans-serif;max-width:580px;margin:0 auto;padding:20px;color:#0f172a;border:1px solid #e2e8f0;border-radius:8px;">',
    `<h2 style="margin:0 0 12px;font-size:18px;font-weight:600;">${safeTitle}</h2>`,
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#1e293b;">${safeMessage}</p>`,
    safeSource,
    `<p style="margin:16px 0 0;padding:10px 12px;background:#f8fafc;border-left:3px solid #cbd5e1;font-size:12px;color:#475569;">${safeDisclaimer}</p>`,
    safeUnsubscribe,
    '</div>',
  ].join('');

  return {
    notificationId: input.notificationId,
    userId: input.userId,
    toEmail: input.toEmail,
    category: input.category,
    subject: `[Visaguide Alert] ${input.title}`,
    textBody,
    htmlBody,
    unsubscribeUrl: input.unsubscribeUrl ?? null,
  };
}
