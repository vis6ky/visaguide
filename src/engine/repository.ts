import type { PassportRuleBundle } from './types';
import { CountryCodeSchema, validatePassportBundle } from './validation';

export interface RuleRepository {
  getPassportBundle(passportCode: string): Promise<PassportRuleBundle | null>;
  hasCachedBundle(passportCode: string): boolean;
  invalidatePassport?(passportCode: string): void;
  clearCache(): void;
}

export type PassportBundleLoader = (passportCode: string) => Promise<unknown | null>;

export interface PassportRuleRepositoryOptions {
  basePath?: string;
  loader?: PassportBundleLoader;
  validCountryCodes?: ReadonlySet<string>;
}

export class PassportRuleRepository implements RuleRepository {
  private readonly basePath: string;
  private readonly customLoader?: PassportBundleLoader;
  private readonly validCountryCodes?: ReadonlySet<string>;
  private readonly cache = new Map<string, PassportRuleBundle | null>();
  private readonly inFlight = new Map<string, Promise<PassportRuleBundle | null>>();

  constructor(options: PassportRuleRepositoryOptions = {}) {
    this.basePath = options.basePath ?? '/data/rules/passports';
    this.customLoader = options.loader;
    this.validCountryCodes = options.validCountryCodes;
  }

  public hasCachedBundle(passportCode: string): boolean {
    return this.cache.has(passportCode.trim().toUpperCase());
  }

  public invalidatePassport(passportCode: string): void {
    const normalized = passportCode.trim().toUpperCase();
    this.cache.delete(normalized);
  }

  public clearCache(): void {
    this.cache.clear();
    this.inFlight.clear();
  }

  public async getPassportBundle(
    passportCode: string
  ): Promise<PassportRuleBundle | null> {
    const normalized = passportCode.trim().toUpperCase();
    const codeCheck = CountryCodeSchema.safeParse(normalized);
    if (!codeCheck.success) {
      throw new Error(
        `Invalid passport code "${passportCode}": ${codeCheck.error.issues[0]?.message ?? 'Invalid format'}`
      );
    }

    if (this.cache.has(normalized)) {
      return this.cache.get(normalized) ?? null;
    }

    const existingPromise = this.inFlight.get(normalized);
    if (existingPromise) {
      return existingPromise;
    }

    const loadPromise = this.loadAndValidate(normalized);
    this.inFlight.set(normalized, loadPromise);

    try {
      const result = await loadPromise;
      this.cache.set(normalized, result);
      return result;
    } finally {
      this.inFlight.delete(normalized);
    }
  }

  private async loadAndValidate(
    passportCode: string
  ): Promise<PassportRuleBundle | null> {
    let rawPayload: unknown | null = null;

    if (this.customLoader) {
      rawPayload = await this.customLoader(passportCode);
    } else {
      // Try live governance API first when using default basePath; seamlessly fall back to static shard JSON
      if (this.basePath === '/data/rules/passports') {
        try {
          const apiRes = await fetch(`/api/passports/${passportCode}`);
          if (apiRes.ok) {
            const contentType = apiRes.headers.get('content-type') ?? '';
            if (contentType.includes('application/json')) {
              rawPayload = await apiRes.json();
            }
          }
        } catch {
          // Static hosting / offline fallback below
        }
      }

      if (rawPayload === null) {
        let urlOrPath = `${this.basePath}/${passportCode}.json`;
        try {
          const fs = await import('fs');
          const path = await import('path');
          const candidates = [
            urlOrPath,
            path.resolve(process.cwd(), 'public', urlOrPath.replace(/^\//, '')),
            path.resolve(process.cwd(), urlOrPath.replace(/^\//, '')),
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

        if (rawPayload === null && !urlOrPath.startsWith('/')) {
          const response = await fetch(urlOrPath);
          if (response.status === 404) {
            return null;
          }
          if (!response.ok) {
            throw new Error(
              `Failed to load visa rules for passport ${passportCode} (HTTP ${response.status})`
            );
          }
          rawPayload = await response.json();
        }
      }
    }

    if (rawPayload === null) {
      return null;
    }

    return validatePassportBundle(rawPayload, this.validCountryCodes);
  }
}
