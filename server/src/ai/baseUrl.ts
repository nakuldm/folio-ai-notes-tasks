const HTTP_PROTOCOLS = new Set(['http:', 'https:']);

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1') {
    return true;
  }

  const ipv4Parts = host.split('.');
  if (ipv4Parts.length !== 4) {
    return false;
  }

  const octets = ipv4Parts.map((part) => Number(part));
  return (
    ipv4Parts.every((part) => /^\d{1,3}$/.test(part)) &&
    octets.every(
      (octet) =>
        Number.isInteger(octet) && octet >= 0 && octet <= 255
    ) &&
    octets[0] === 127
  );
}

export function normalizeAiBaseUrl(rawValue: string): string {
  const value = rawValue.trim();
  if (!value) {
    throw new Error('FREELLMAPI_BASE_URL is required.');
  }
  if (value.includes('?') || value.includes('#')) {
    throw new Error(
      'FREELLMAPI_BASE_URL must not contain query parameters or fragments.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('FREELLMAPI_BASE_URL must be a valid absolute URL.');
  }

  if (!HTTP_PROTOCOLS.has(parsed.protocol)) {
    throw new Error('FREELLMAPI_BASE_URL must use http:// or https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('FREELLMAPI_BASE_URL must not contain embedded credentials.');
  }
  if (parsed.search || parsed.hash) {
    throw new Error(
      'FREELLMAPI_BASE_URL must not contain query parameters or fragments.'
    );
  }
  if (parsed.protocol === 'http:' && !isLoopbackHostname(parsed.hostname)) {
    throw new Error(
      'FREELLMAPI_BASE_URL must use https:// for non-loopback hosts.'
    );
  }

  return value.replace(/\/+$/, '');
}
