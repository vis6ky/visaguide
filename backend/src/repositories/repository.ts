import fs from 'node:fs';
import path from 'node:path';
import type { PassportRuleBundle } from '@visaguide/shared-types';
import { resolveBackendDataDir } from '../config/paths';
import { CountryCodeSchema, validatePassportBundle } from '../engine/validation';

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
    this.basePath =
      options.basePath ?? path.join(resolveBackendDataDir(), 'rules', 'passports');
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
      const candidates = this.resolveFileCandidates(passportCode);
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

    return validatePassportBundle(rawPayload, this.validCountryCodes);
  }

  private resolveFileCandidates(passportCode: string): string[] {
    const dataDir = resolveBackendDataDir();
    const cleaned = this.basePath.replace(/^\/+/, '');
    const suffix = cleaned.startsWith('data/')
      ? cleaned.slice('data/'.length)
      : cleaned;
    return [
      path.join(this.basePath, `${passportCode}.json`),
      path.resolve(dataDir, suffix, `${passportCode}.json`),
      path.resolve(dataDir, 'rules', 'passports', `${passportCode}.json`),
    ];
  }
}
