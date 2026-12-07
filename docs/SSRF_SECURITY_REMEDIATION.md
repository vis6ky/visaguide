# SSRF Security Remediation Report (`F-02`)
**Date:** December 7, 2026  
**Status:** Fixed and Verified

## Overview
To prevent Server-Side Request Forgery (`SSRF`) during automated source verification and portal checks, `/server/ssrfGuard.ts` implements rigorous security controls on all outbound HTTP requests initiated by the server.

## Implemented Controls
1. **Strict Protocol Enforcement:** Only `https:` URLs are permitted. `http:`, `file:`, `ftp:`, or custom protocol schemes are rejected outright.
2. **IP CIDR Blocking:** Resolved destination IP addresses are checked against private, loopback, link-local, multicast, and reserved IPv4/IPv6 ranges:
   - IPv4: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.0/8`, `169.254.0.0/16`, `0.0.0.0/8`, `100.64.0.0/10`, `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, `224.0.0.0/4`, `240.0.0.0/4`.
   - IPv6: `::1/128`, `fc00::/7`, `fe80::/10`, `ff00::/8`, `::ffff:0:0/96`.
3. **DNS Pre-Resolution & Socket Pinning:** Hostnames are resolved via `dns.promises.lookup` prior to connection. The resolved IP address is verified against public IP ranges and pinned directly in custom socket `net.connect` options to prevent DNS rebinding attacks.
4. **Redirect Policy Validation:** Redirect hops are restricted to a maximum of 3. Each redirect destination URL is re-evaluated against protocol, IP CIDR, and domain policy. Cross-origin redirects are blocked unless the redirect target shares the same official domain root or is registered in the official source registry.
5. **Payload Limits & Timeouts:** Outbound requests enforce a strict 5-second connection timeout and a 2MB maximum response body size cap to prevent denial-of-service via large payload floods.
