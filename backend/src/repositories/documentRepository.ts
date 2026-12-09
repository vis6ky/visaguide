import fs from 'node:fs';
import path from 'node:path';
import type { DocumentRuleBundle } from '@visaguide/shared-types';
import { resolveBackendDataDir } from '../config/paths';
import { validateDocumentBundle } from '../engine/documentValidation';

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
    this.bundleUrl =
      options.bundleUrl ?? path.join(resolveBackendDataDir(), 'rules', 'documents', 'index.json');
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
    let rawPayload: unknown | null = null;

    if (this.customLoader) {
      rawPayload = await this.customLoader();
    } else {
      const dataDir = resolveBackendDataDir();
      const cleaned = this.bundleUrl.replace(/^\/+/, '');
      const suffix = cleaned.startsWith('data/')
        ? cleaned.slice('data/'.length)
        : cleaned;
      const candidates = [
        this.bundleUrl,
        path.resolve(dataDir, suffix),
        path.resolve(dataDir, 'rules', 'documents', 'index.json'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          rawPayload = JSON.parse(fs.readFileSync(candidate, 'utf8'));
          break;
        }
      }
    }

    if (rawPayload === null) {
      return null;
    }

    return validateDocumentBundle(rawPayload, this.validCountryCodes);
  }
}
