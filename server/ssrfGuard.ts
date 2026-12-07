import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';

export interface DnsAddressRecord {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsAddressRecord[]>;

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  maxResponseBytes?: number;
  userAgent?: string;
  approvedHosts?: ReadonlySet<string>;
  customFetcher?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

export interface SafeFetchResult {
  ok: boolean;
  httpStatus: number | null;
  contentType: string | null;
  rawBody: string | null;
  finalUrl: string;
  redirectsFollowed: number;
  pinnedAddresses: string[];
  error: string | null;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_REDIRECTS = 3;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB

const MULTI_LABEL_PUBLIC_SLDS = new Set([
  'gov',
  'gob',
  'gouv',
  'govt',
  'go',
  'co',
  'com',
  'org',
  'net',
  'edu',
  'ac',
  'mil',
  'or',
  'ne',
  'ed',
]);

export function normalizeHostname(rawHost: string): string {
  const trimmed = rawHost.trim().toLowerCase();
  const withoutBrackets =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1)
      : trimmed;
  return withoutBrackets.replace(/\.+$/, '');
}

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    value = ((value << 8) | num) >>> 0;
  }
  return value >>> 0;
}

function isInIpv4Cidr(ipInt: number, baseStr: string, prefixLen: number): boolean {
  const baseInt = parseIpv4ToUint32(baseStr);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function isPublicIpv4Int(ipInt: number): boolean {
  const blockedCidrs: Array<[string, number]> = [
    ['0.0.0.0', 8],       // Unspecified / current network
    ['10.0.0.0', 8],      // RFC 1918 private
    ['100.64.0.0', 10],   // RFC 6598 Carrier-grade NAT
    ['127.0.0.0', 8],     // Loopback
    ['169.254.0.0', 16],  // Link-local / cloud metadata
    ['172.16.0.0', 12],   // RFC 1918 private
    ['192.0.0.0', 24],    // IETF protocol assignments
    ['192.0.2.0', 24],    // TEST-NET-1
    ['192.88.99.0', 24],  // 6to4 relay anycast
    ['192.168.0.0', 16],  // RFC 1918 private
    ['198.18.0.0', 15],   // Benchmarking
    ['198.51.100.0', 24], // TEST-NET-2
    ['203.0.113.0', 24],  // TEST-NET-3
    ['224.0.0.0', 4],     // Multicast
    ['240.0.0.0', 4],     // Reserved & broadcast
  ];
  for (const [base, prefix] of blockedCidrs) {
    if (isInIpv4Cidr(ipInt, base, prefix)) return false;
  }
  return true;
}

function parseIpv6ToHextets(rawIp: string): number[] | null {
  const normalized = normalizeHostname(rawIp);
  if (!normalized || normalized.includes('%')) return null;

  let working = normalized;
  // Convert trailing dotted IPv4 segment (e.g. ::ffff:127.0.0.1) to two hex groups
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Part = working.slice(lastColon + 1);
    const v4Int = parseIpv4ToUint32(ipv4Part);
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right = doubleColonParts.length === 2 && doubleColonParts[1] ? doubleColonParts[1].split(':') : [];

  if (doubleColonParts.length === 1 && left.length !== 8) return null;
  if (doubleColonParts.length === 2 && left.length + right.length >= 8) return null;

  const missing = doubleColonParts.length === 2 ? 8 - (left.length + right.length) : 0;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const hextets: number[] = [];
  for (const grp of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(grp)) return null;
    hextets.push(parseInt(grp, 16));
  }
  return hextets;
}

function isPublicIpv6Hextets(h: number[]): boolean {
  const isAllZeroPrefix = (count: number) => h.slice(0, count).every((v) => v === 0);

  // ::/128 (unspecified) and ::1/128 (loopback)
  if (isAllZeroPrefix(7) && (h[7] === 0 || h[7] === 1)) {
    return false;
  }

  // IPv4-mapped IPv6 ::ffff:0:0/96 -> validate underlying IPv4 address
  if (isAllZeroPrefix(5) && h[5] === 0xffff) {
    const ipv4Int = (((h[6] & 0xffff) << 16) | (h[7] & 0xffff)) >>> 0;
    return isPublicIpv4Int(ipv4Int);
  }

  // IPv4-compatible IPv6 ::/96 (deprecated) -> validate underlying IPv4
  if (isAllZeroPrefix(6)) {
    const ipv4Int = (((h[6] & 0xffff) << 16) | (h[7] & 0xffff)) >>> 0;
    return isPublicIpv4Int(ipv4Int);
  }

  // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    const ipv4Int = (((h[6] & 0xffff) << 16) | (h[7] & 0xffff)) >>> 0;
    return isPublicIpv4Int(ipv4Int);
  }
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0x0001) {
    return false;
  }

  // Discard prefix 100::/64
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) {
    return false;
  }

  // Documentation 2001:db8::/32
  if (h[0] === 0x2001 && h[1] === 0x0db8) {
    return false;
  }

  // Teredo 2001::/32
  if (h[0] === 0x2001 && h[1] === 0x0000) {
    return false;
  }

  // 6to4 2002::/16 -> embedded IPv4 in h[1], h[2]
  if (h[0] === 0x2002) {
    const ipv4Int = (((h[1] & 0xffff) << 16) | (h[2] & 0xffff)) >>> 0;
    return isPublicIpv4Int(ipv4Int);
  }

  // Unique Local Addresses fc00::/7 (fc00:: - fdff::)
  if ((h[0] & 0xfe00) === 0xfc00) {
    return false;
  }

  // Link-local fe80::/10
  if ((h[0] & 0xffc0) === 0xfe80) {
    return false;
  }

  // Deprecated site-local fec0::/10
  if ((h[0] & 0xffc0) === 0xfec0) {
    return false;
  }

  // Multicast ff00::/8
  if ((h[0] & 0xff00) === 0xff00) {
    return false;
  }

  // Only allow Global Unicast Space (2000::/3)
  return (h[0] & 0xe000) === 0x2000;
}

export function isPublicIpAddress(rawIp: string): boolean {
  const normalized = normalizeHostname(rawIp);
  if (!normalized || normalized.includes('%')) return false;
  const family = net.isIP(normalized);
  if (family === 4) {
    const ipInt = parseIpv4ToUint32(normalized);
    return ipInt !== null && isPublicIpv4Int(ipInt);
  }
  if (family === 6) {
    const hextets = parseIpv6ToHextets(normalized);
    return hextets !== null && isPublicIpv6Hextets(hextets);
  }
  return false;
}

function getRegistrableSuffix(host: string): string {
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return host;
  const secondLast = parts[parts.length - 2];
  if (parts.length >= 3 && MULTI_LABEL_PUBLIC_SLDS.has(secondLast)) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

export function isRelatedOfficialRedirectHost(
  originUrl: string,
  targetUrl: string,
  approvedHosts?: ReadonlySet<string>
): boolean {
  try {
    const originHost = normalizeHostname(new URL(originUrl).hostname);
    const targetHost = normalizeHostname(new URL(targetUrl).hostname);
    if (!originHost || !targetHost) return false;
    if (originHost === targetHost) return true;
    if (approvedHosts && approvedHosts.has(targetHost)) return true;

    // Never relate raw IP literals across redirects
    if (net.isIP(originHost) !== 0 || net.isIP(targetHost) !== 0) {
      return false;
    }

    const originReg = getRegistrableSuffix(originHost);
    const targetReg = getRegistrableSuffix(targetHost);
    return originReg === targetReg && originReg.includes('.');
  } catch {
    return false;
  }
}

export function isSafeOfficialHttpsUrl(
  rawUrl: string,
  options?: { allowedHosts?: ReadonlySet<string> }
): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port !== '' && parsed.port !== '443') return false;

    const host = normalizeHostname(parsed.hostname);
    if (!host || host.includes('%')) return false;

    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.arpa') ||
      host.endsWith('.home') ||
      host.endsWith('.lan')
    ) {
      return false;
    }

    const ipFamily = net.isIP(host);
    if (ipFamily !== 0) {
      if (!isPublicIpAddress(host)) return false;
    } else {
      // Must be a multi-label public domain name
      if (!host.includes('.') || host.startsWith('.') || host.includes('..')) {
        return false;
      }
    }

    if (options?.allowedHosts && !options.allowedHosts.has(host)) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function defaultDnsLookup(hostname: string): Promise<DnsAddressRecord[]> {
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => ({ address: r.address, family: r.family }));
}

export async function resolveAndValidateHostname(
  rawHostname: string,
  dnsLookup: DnsLookupFn = defaultDnsLookup
): Promise<{ pinnedAddress: string; pinnedFamily: number; allAddresses: string[] }> {
  const host = normalizeHostname(rawHostname);
  const ipFamily = net.isIP(host);
  if (ipFamily !== 0) {
    if (!isPublicIpAddress(host)) {
      throw new Error(`SSRF blocked: non-public IP literal "${host}" is prohibited.`);
    }
    return { pinnedAddress: host, pinnedFamily: ipFamily, allAddresses: [host] };
  }

  let records: DnsAddressRecord[];
  try {
    records = await dnsLookup(host);
  } catch (err) {
    throw new Error(
      `SSRF fail-closed: DNS resolution failed for "${host}" (${err instanceof Error ? err.message : 'lookup error'})`
    );
  }

  if (!records || records.length === 0) {
    throw new Error(`SSRF fail-closed: DNS returned no records for "${host}".`);
  }

  const allAddresses: string[] = [];
  for (const rec of records) {
    if (!isPublicIpAddress(rec.address)) {
      throw new Error(
        `SSRF blocked: "${host}" resolved to prohibited non-public IP "${rec.address}".`
      );
    }
    allAddresses.push(rec.address);
  }

  return {
    pinnedAddress: records[0].address,
    pinnedFamily: records[0].family || net.isIP(records[0].address) || 4,
    allAddresses,
  };
}

function executePinnedHttpsGet(params: {
  targetUrl: string;
  pinnedAddress: string;
  pinnedFamily: number;
  timeoutMs: number;
  maxResponseBytes: number;
  userAgent: string;
}): Promise<{
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(params.targetUrl);
    let settled = false;

    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = https.request(
      {
        protocol: 'https:',
        hostname: parsed.hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        servername: normalizeHostname(parsed.hostname),
        headers: {
          Host: parsed.host,
          'User-Agent': params.userAgent,
          Accept: 'text/html,application/json,text/plain,*/*',
        },
        lookup: (_hostname, opts, cb) => {
          // Return ONLY the validated pinned IP; prevents DNS rebinding TOCTOU
          if (typeof opts === 'function') {
            (opts as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
              null,
              params.pinnedAddress,
              params.pinnedFamily
            );
            return;
          }
          if (opts && typeof opts === 'object' && opts.all) {
            (
              cb as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: Array<{ address: string; family: number }>
              ) => void
            )(null, [{ address: params.pinnedAddress, family: params.pinnedFamily }]);
            return;
          }
          cb(null, params.pinnedAddress, params.pinnedFamily);
        },
      },
      (res) => {
        const remoteIp = res.socket?.remoteAddress;
        if (remoteIp && !isPublicIpAddress(remoteIp)) {
          res.destroy();
          finishErr(new Error(`SSRF blocked: connected socket IP "${remoteIp}" is non-public.`));
          return;
        }

        const contentLengthHeader = res.headers['content-length'];
        const declaredLen =
          typeof contentLengthHeader === 'string' ? Number(contentLengthHeader) : NaN;
        if (Number.isFinite(declaredLen) && declaredLen > params.maxResponseBytes) {
          res.destroy();
          finishErr(
            new Error(
              `Response size (${declaredLen} bytes) exceeds limit of ${params.maxResponseBytes} bytes.`
            )
          );
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > params.maxResponseBytes) {
            res.destroy();
            finishErr(
              new Error(`Response stream exceeded maximum allowed ${params.maxResponseBytes} bytes.`)
            );
            return;
          }
          chunks.push(buf);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });

        res.on('error', (err) => finishErr(err));
      }
    );

    req.setTimeout(params.timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${params.timeoutMs}ms`));
    });
    req.on('error', (err) => finishErr(err));
    req.end();
  });
}

async function readResponseWithSizeLimit(res: Response, maxBytes: number): Promise<string> {
  const lenHeader = res.headers?.get('content-length');
  if (lenHeader) {
    const parsedLen = Number(lenHeader);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new Error(`Response size (${parsedLen} bytes) exceeds limit of ${maxBytes} bytes.`);
    }
  }

  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Response exceeded maximum allowed ${maxBytes} bytes.`);
    }
    return text;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Response stream exceeded maximum allowed ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

export async function safeFetchOfficialUrl(
  initialUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const userAgent =
    options.userAgent ?? 'GlobalVisaEligibilityMonitor/5.0 (read-only official verification check)';

  let currentUrl = initialUrl;
  let redirectsFollowed = 0;
  const pinnedAddresses: string[] = [];

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isSafeOfficialHttpsUrl(currentUrl)) {
      return {
        ok: false,
        httpStatus: null,
        contentType: null,
        rawBody: null,
        finalUrl: currentUrl,
        redirectsFollowed,
        pinnedAddresses,
        error: `SSRF blocked: URL "${currentUrl}" is not a valid public HTTPS endpoint.`,
      };
    }

    if (hop > 0 && !isRelatedOfficialRedirectHost(initialUrl, currentUrl, options.approvedHosts)) {
      return {
        ok: false,
        httpStatus: null,
        contentType: null,
        rawBody: null,
        finalUrl: currentUrl,
        redirectsFollowed,
        pinnedAddresses,
        error: `SSRF blocked: redirect target "${currentUrl}" points to an unrelated or unauthorized host.`,
      };
    }

    let pinnedAddress = '';
    let pinnedFamily = 4;

    const shouldValidateDns = Boolean(options.dnsLookup || !options.customFetcher);
    if (shouldValidateDns) {
      try {
        const parsedHost = new URL(currentUrl).hostname;
        const resolved = await resolveAndValidateHostname(
          parsedHost,
          options.dnsLookup ?? defaultDnsLookup
        );
        pinnedAddress = resolved.pinnedAddress;
        pinnedFamily = resolved.pinnedFamily;
        pinnedAddresses.push(pinnedAddress);
      } catch (err) {
        return {
          ok: false,
          httpStatus: null,
          contentType: null,
          rawBody: null,
          finalUrl: currentUrl,
          redirectsFollowed,
          pinnedAddresses,
          error: err instanceof Error ? err.message : 'DNS validation failed',
        };
      }
    }

    let statusCode: number;
    let contentType: string | null = null;
    let locationHeader: string | null = null;
    let bodyText = '';

    if (options.customFetcher) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await options.customFetcher(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': userAgent,
          },
        });
        clearTimeout(timer);
        statusCode = res.status;
        contentType = res.headers?.get('content-type') ?? null;
        locationHeader = res.headers?.get('location') ?? null;

        if (statusCode < 300 || statusCode >= 400) {
          bodyText = await readResponseWithSizeLimit(res, maxResponseBytes);
        }
      } catch (err) {
        clearTimeout(timer);
        return {
          ok: false,
          httpStatus: null,
          contentType: null,
          rawBody: null,
          finalUrl: currentUrl,
          redirectsFollowed,
          pinnedAddresses,
          error: err instanceof Error ? err.message : 'Fetch error',
        };
      }
    } else {
      try {
        const res = await executePinnedHttpsGet({
          targetUrl: currentUrl,
          pinnedAddress,
          pinnedFamily,
          timeoutMs,
          maxResponseBytes,
          userAgent,
        });
        statusCode = res.statusCode;
        const rawCt = res.headers['content-type'];
        contentType = Array.isArray(rawCt) ? rawCt[0] ?? null : rawCt ?? null;
        const rawLoc = res.headers.location;
        locationHeader = Array.isArray(rawLoc) ? rawLoc[0] ?? null : rawLoc ?? null;
        bodyText = res.body;
      } catch (err) {
        return {
          ok: false,
          httpStatus: null,
          contentType: null,
          rawBody: null,
          finalUrl: currentUrl,
          redirectsFollowed,
          pinnedAddresses,
          error: err instanceof Error ? err.message : 'HTTPS connection failed',
        };
      }
    }

    if (statusCode >= 300 && statusCode < 400) {
      if (!locationHeader) {
        return {
          ok: false,
          httpStatus: statusCode,
          contentType,
          rawBody: null,
          finalUrl: currentUrl,
          redirectsFollowed,
          pinnedAddresses,
          error: `HTTP ${statusCode} redirect missing Location header.`,
        };
      }
      if (hop >= maxRedirects) {
        return {
          ok: false,
          httpStatus: statusCode,
          contentType,
          rawBody: null,
          finalUrl: currentUrl,
          redirectsFollowed,
          pinnedAddresses,
          error: `Redirect limit exceeded (max ${maxRedirects} hops).`,
        };
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(locationHeader, currentUrl).toString();
      } catch {
        return {
          ok: false,
          httpStatus: statusCode,
          contentType,
          rawBody: null,
          finalUrl: currentUrl,
          redirectsFollowed,
          pinnedAddresses,
          error: 'Malformed redirect target URL.',
        };
      }
      currentUrl = nextUrl;
      redirectsFollowed += 1;
      continue;
    }

    if (statusCode < 200 || statusCode >= 300) {
      return {
        ok: false,
        httpStatus: statusCode,
        contentType,
        rawBody: null,
        finalUrl: currentUrl,
        redirectsFollowed,
        pinnedAddresses,
        error: `HTTP ${statusCode}`,
      };
    }

    return {
      ok: true,
      httpStatus: statusCode,
      contentType,
      rawBody: bodyText,
      finalUrl: currentUrl,
      redirectsFollowed,
      pinnedAddresses,
      error: null,
    };
  }

  return {
    ok: false,
    httpStatus: null,
    contentType: null,
    rawBody: null,
    finalUrl: currentUrl,
    redirectsFollowed,
    pinnedAddresses,
    error: `Redirect limit exceeded (max ${maxRedirects} hops).`,
  };
}
