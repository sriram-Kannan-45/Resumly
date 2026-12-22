import dns from 'node:dns/promises';
import net from 'node:net';

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidr4(ipInt, baseStr, prefix) {
  const baseInt = ipv4ToInt(baseStr);
  if (baseInt === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateOrReservedIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return true;
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = ip.indexOf('%');
  const cleanIp = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;
  const version = net.isIP(cleanIp);
  if (version === 0) return true;

  if (version === 4) {
    const n = ipv4ToInt(cleanIp);
    if (n === null) return true;
    return (
      inCidr4(n, '0.0.0.0', 8) || // Current network / unspecified
      inCidr4(n, '10.0.0.0', 8) || // RFC1918
      inCidr4(n, '100.64.0.0', 10) || // Carrier-grade NAT
      inCidr4(n, '127.0.0.0', 8) || // Loopback
      inCidr4(n, '169.254.0.0', 16) || // Link-local / cloud metadata
      inCidr4(n, '172.16.0.0', 12) || // RFC1918
      inCidr4(n, '192.0.0.0', 24) || // IETF Protocol Assignments
      inCidr4(n, '192.0.2.0', 24) || // TEST-NET-1
      inCidr4(n, '192.168.0.0', 16) || // RFC1918
      inCidr4(n, '198.18.0.0', 15) || // Benchmarking
      inCidr4(n, '198.51.100.0', 24) || // TEST-NET-2
      inCidr4(n, '203.0.113.0', 24) || // TEST-NET-3
      inCidr4(n, '224.0.0.0', 4) || // Multicast
      inCidr4(n, '240.0.0.0', 4) // Reserved + broadcast
    );
  }

  // IPv6 checks
  if (cleanIp === '::' || cleanIp === '::1') return true;
  if (cleanIp.startsWith('::ffff:')) {
    const mapped = cleanIp.slice('::ffff:'.length);
    if (net.isIP(mapped) === 4) {
      return isPrivateOrReservedIp(mapped);
    }
    // Hex-form IPv4-mapped IPv6 (e.g. ::ffff:7f00:1)
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIp(dotted);
    }
    return true;
  }
  const firstHextet = parseInt(cleanIp.split(':')[0] || '0', 16);
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 Unique local
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 Link-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
  return false;
}

export async function validateTargetUrl(rawUrl, options = {}) {
  const allowPrivate = Boolean(options.allowPrivate);
  const lookupFn = options.lookupFn ?? ((host) => dns.lookup(host, { all: true, verbatim: true }));

  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Target URL is required.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid target URL format.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URL credentials are not allowed.');
  }

  if (parsed.protocol !== 'https:' && !(allowPrivate && parsed.protocol === 'http:')) {
    throw new Error('Only HTTPS target URLs are permitted by the relay.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new Error('Target hostname is missing.');
  }

  if (!allowPrivate) {
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      throw new Error('Local/internal hostnames are blocked by SSRF policy.');
    }

    if (net.isIP(host) !== 0) {
      if (isPrivateOrReservedIp(host)) {
        throw new Error('Private or reserved IP addresses are blocked by SSRF policy.');
      }
      return parsed;
    }

    let records;
    try {
      records = await lookupFn(host);
    } catch {
      throw new Error('Unable to resolve target hostname.');
    }

    if (!Array.isArray(records) || records.length === 0) {
      throw new Error('Target hostname did not resolve to any address.');
    }

    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('Target hostname resolves to a blocked private/reserved IP.');
      }
    }
  }

  return parsed;
}
