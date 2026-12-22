import { describe, expect, it } from 'vitest';
import { isPrivateOrReservedIp, validateTargetUrl } from '../server/ssrf.mjs';

describe('relay SSRF guard', () => {
  it('blocks private, loopback, metadata, and IPv4-mapped IPv6 addresses', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.5',
      '172.16.0.1',
      '192.168.1.10',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      'fc00::1',
      'fe80::1',
    ];
    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('104.18.7.192')).toBe(false);
  });

  it('rejects HTTP, credentials, localhost, and DNS rebinding to private IPs', async () => {
    await expect(validateTargetUrl('http://api.openai.com/v1/chat/completions')).rejects.toThrow(/HTTPS/);
    await expect(validateTargetUrl('https://user:pass@api.openai.com/v1')).rejects.toThrow(/credentials/);
    await expect(validateTargetUrl('https://localhost:8080/v1')).rejects.toThrow(/blocked/);
    await expect(validateTargetUrl('https://169.254.169.254/latest/meta-data')).rejects.toThrow(/blocked/);
    await expect(
      validateTargetUrl('https://evil.example.com/v1', {
        lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
      })
    ).rejects.toThrow(/private\/reserved/);
  });

  it('allows public HTTPS URLs resolving to public IPs', async () => {
    const parsed = await validateTargetUrl('https://api.openai.com/v1/chat/completions', {
      lookupFn: async () => [{ address: '104.18.7.192', family: 4 }],
    });
    expect(parsed.hostname).toBe('api.openai.com');
  });
});
