const raw = process.env.FOLIO_BASE_URL_TO_VALIDATE || '';
const value = raw.trim();

if (!value || value.includes('?') || value.includes('#')) {
  process.exit(1);
}

let parsed;
try {
  parsed = new URL(value);
} catch {
  process.exit(1);
}

if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
  process.exit(1);
}
if (parsed.username || parsed.password) {
  process.exit(1);
}
if (parsed.search || parsed.hash) {
  process.exit(1);
}

const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
let isLoopback = host === 'localhost' || host === '::1';
if (!isLoopback) {
  const parts = host.split('.');
  if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part))) {
    const octets = parts.map(Number);
    isLoopback =
      octets.every(
        (octet) =>
          Number.isInteger(octet) && octet >= 0 && octet <= 255
      ) && octets[0] === 127;
  }
}

if (parsed.protocol === 'http:' && !isLoopback) {
  process.exit(1);
}
