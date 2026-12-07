import type { DocumentRuleBundle } from './types';
import { validateDocumentBundle } from './documentValidation';

export interface DocumentRuleRepository {
  getDocumentBundle(): Promise<DocumentRuleBundle | null>;
  hasCachedBundle(): boolean;
  clearCache(): void;
}

export type DocumentBundleLoader = () => Promise<unknown | null>;

export interface StaticDocumentRuleRepositoryOptions {
  bundleUrl?: string;
  loader?: DocumentBundleLoader;
  validCountryCodes?: ReadonlySet<string>;
}

export class StaticDocumentRuleRepository implements DocumentRuleRepository {
  private readonly bundleUrl: string;
  private readonly customLoader?: DocumentBundleLoader;
  private readonly validCountryCodes?: ReadonlySet<string>;
  private cachedBundle: DocumentRuleBundle | null | undefined = undefined;
  private inFlight: Promise<DocumentRuleBundle | null> | null = null;

  constructor(options: StaticDocumentRuleRepositoryOptions = {}) {
    this.bundleUrl = options.bundleUrl ?? '/data/rules/documents/index.json';
    this.customLoader = options.loader;
    this.validCountryCodes = options.validCountryCodes;
  }

  public hasCachedBundle(): boolean {
    return this.cachedBundle !== undefined;
  }

  public clearCache(): void {
    this.cachedBundle = undefined;
    this.inFlight = null;
  }

  public async getDocumentBundle(): Promise<DocumentRuleBundle | null> {
    if (this.cachedBundle !== undefined) {
      return this.cachedBundle;
    }
    if (this.inFlight) {
      return this.inFlight;
    }

    this.inFlight = this.loadAndValidate();
    try {
      const result = await this.inFlight;
      this.cachedBundle = result;
      return result;
    } finally {
      this.inFlight = null;
    }
  }

  private async loadAndValidate(): Promise<DocumentRuleBundle | null> {
    let rawPayload: unknown | null;

    if (this.customLoader) {
      rawPayload = await this.customLoader();
    } else {
      if (this.bundleUrl === '/data/rules/documents/index.json') {
        try {
          const liveResponse = await fetch('/api/visa/documents');
          const contentType = liveResponse.headers?.get?.('content-type') ?? '';
          if (liveResponse.ok && contentType.includes('application/json')) {
            rawPayload = await liveResponse.json();
            return rawPayload === null
              ? null
              : validateDocumentBundle(rawPayload, this.validCountryCodes);
          }
        } catch {
          // Fall back to static bundle when governance server is absent
        }
      }

      try {
        const fs = await import('fs');
        const path = await import('path');
        const candidates = [
          this.bundleUrl,
          path.resolve(process.cwd(), 'public', this.bundleUrl.replace(/^\//, '')),
          path.resolve(process.cwd(), this.bundleUrl.replace(/^\//, '')),
        ];
        for (const candidate of candidates) {
          if (fs.existsSync(candidate)) {
            rawPayload = JSON.parse(fs.readFileSync(candidate, 'utf8'));
            break;
          }
        }
      } catch {
        // ignore
      }

      if (rawPayload === null && !this.bundleUrl.startsWith('/')) {
        const response = await fetch(this.bundleUrl);
        if (response.status === 404) {
          return null;
        }
        if (!response.ok) {
          throw new Error(
            `Failed to load document eligibility rules (HTTP ${response.status})`
          );
        }
        rawPayload = await response.json();
      }
    }

    if (rawPayload === null) {
      return null;
    }

    return validateDocumentBundle(rawPayload, this.validCountryCodes);
  }
}
