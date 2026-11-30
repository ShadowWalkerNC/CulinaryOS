import { describe, expect, it } from 'bun:test';
import { getApiBase, getSaasApiBase, getTenantId, normalizeLocalApiBase } from '../../packages/shared/src/api-client.ts';

describe('API base loopback normalization', () => {
  it('keeps packaged API requests same-origin on a LAN tablet or HTTPS domain', () => {
    const previous = process.env.VITE_API_URL;
    try {
      process.env.VITE_API_URL = '/';
      expect(`${getApiBase()}/v1/orders`).toBe('/v1/orders');
    } finally {
      if (previous === undefined) delete process.env.VITE_API_URL;
      else process.env.VITE_API_URL = previous;
    }
  });
  it('uses IPv4 for an HTTP localhost development API', () => {
    expect(normalizeLocalApiBase('http://localhost:3000')).toBe('http://127.0.0.1:3000');
  });

  it('preserves an explicit IPv4 or remote API address', () => {
    expect(normalizeLocalApiBase('http://127.0.0.1:3000')).toBe('http://127.0.0.1:3000');
    expect(normalizeLocalApiBase('https://api.example.com')).toBe('https://api.example.com');
  });

  it('does not rewrite HTTPS localhost, whose certificate name is significant', () => {
    expect(normalizeLocalApiBase('https://localhost:3000')).toBe('https://localhost:3000');
  });

  it('reads the tenant from the environment with the demo default as fallback', () => {
    expect(getTenantId()).toBe('00000000-0000-0000-0000-000000000001');
    const previous = process.env.VITE_TENANT_ID;
    try {
      process.env.VITE_TENANT_ID = 'tenant-from-env';
      expect(getTenantId()).toBe('tenant-from-env');
    } finally {
      if (previous === undefined) delete process.env.VITE_TENANT_ID;
      else process.env.VITE_TENANT_ID = previous;
    }
  });

  it('prefers an explicit IPv4 API address over the loopback default', () => {
    const previous = process.env.VITE_API_URL;
    try {
      process.env.VITE_API_URL = 'http://127.0.0.1:53201';
      expect(getApiBase()).toBe('http://127.0.0.1:53201');
    } finally {
      if (previous === undefined) delete process.env.VITE_API_URL;
      else process.env.VITE_API_URL = previous;
    }
  });
});

describe('SaaS API base resolution (R04 split)', () => {
  const KEYS = ['VITE_SAAS_URL', 'CULINARYOS_SAAS_URL', 'VITE_API_URL'] as const;

  function snapshot(): Record<string, string | undefined> {
    return {
      VITE_SAAS_URL: process.env.VITE_SAAS_URL,
      CULINARYOS_SAAS_URL: process.env.CULINARYOS_SAAS_URL,
      VITE_API_URL: process.env.VITE_API_URL,
    };
  }

  function restore(previous: Record<string, string | undefined>): void {
    for (const key of KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }

  it('prefers explicit VITE_SAAS_URL over every fallback', () => {
    const previous = snapshot();
    try {
      process.env.VITE_SAAS_URL = 'https://saas.example.com';
      process.env.CULINARYOS_SAAS_URL = 'https://other.example.com';
      process.env.VITE_API_URL = 'https://legacy.example.com';
      expect(getSaasApiBase()).toBe('https://saas.example.com');
    } finally {
      restore(previous);
    }
  });

  it('falls back to CULINARYOS_SAAS_URL, then legacy VITE_API_URL', () => {
    const previous = snapshot();
    try {
      delete process.env.VITE_SAAS_URL;
      process.env.CULINARYOS_SAAS_URL = 'https://other.example.com';
      process.env.VITE_API_URL = 'https://legacy.example.com';
      expect(getSaasApiBase()).toBe('https://other.example.com');
      delete process.env.CULINARYOS_SAAS_URL;
      expect(getSaasApiBase()).toBe('https://legacy.example.com');
    } finally {
      restore(previous);
    }
  });

  it('fails closed on unconfigured or same-origin deployments', () => {
    const previous = snapshot();
    try {
      delete process.env.VITE_SAAS_URL;
      delete process.env.CULINARYOS_SAAS_URL;
      delete process.env.VITE_API_URL;
      expect(getSaasApiBase()).toBe('');
      process.env.VITE_API_URL = '/';
      expect(getSaasApiBase()).toBe('');
    } finally {
      restore(previous);
    }
  });
});
