import type { ResidenceRuleBundle } from './types';
import { validateResidenceBundle } from './residenceValidation';

export interface ResidenceRuleRepository {
  getResidenceBundle(): Promise<ResidenceRuleBundle | null>;
  hasCachedBundle(): boolean;
  clearCache(): void;
}

export type ResidenceBundleLoader = () => Promise<unknown | null>;

export interface StaticResidenceRuleRepositoryOptions {
  bundleUrl?: string;
  loader?: ResidenceBundleLoader;
  validCountryCodes?: ReadonlySet<string>;
}

export class StaticResidenceRuleRepository implements ResidenceRuleRepository {
  private readonly bundleUrl: string;
  private readonly customLoader?: ResidenceBundleLoader;
  private readonly validCountryCodes?: ReadonlySet<string>;
  private cachedBundle: ResidenceRuleBundle | null | undefined = undefined;
  private inFlight: Promise<ResidenceRuleBundle | null> | null = null;

  constructor(options: StaticResidenceRuleRepositoryOptions = {}) {
    this.bundleUrl = options.bundleUrl ?? '/data/rules/residence/index.json';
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

  public async getResidenceBundle(): Promise<ResidenceRuleBundle | null> {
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

  private async loadAndValidate(): Promise<ResidenceRuleBundle | null> {
    let rawPayload: unknown | null;

    if (this.customLoader) {
      rawPayload = await this.customLoader();
    } else {
      const response = await fetch(this.bundleUrl);
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(
          `Failed to load residence eligibility rules (HTTP ${response.status})`
        );
      }
      rawPayload = await response.json();
    }

    if (rawPayload === null) {
      return null;
    }

    return validateResidenceBundle(rawPayload, this.validCountryCodes);
  }
}
