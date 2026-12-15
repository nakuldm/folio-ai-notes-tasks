#!/usr/bin/env node

const mode = process.argv[2];

if (mode !== 'encode' && mode !== 'decode') {
  process.stderr.write('[ERROR] Usage: api-key-codec.mjs <encode|decode>\n');
  process.exit(2);
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
});
process.stdin.on('end', () => {
  try {
    if (mode === 'encode') {
      process.stdout.write(Buffer.from(input, 'utf8').toString('base64'));
      return;
    }

    const bytes = Buffer.from(input.trim(), 'base64');
    if (bytes.toString('base64').replace(/=+$/, '') !== input.trim().replace(/=+$/, '')) {
      throw new Error('Invalid base64 input');
    }
    process.stdout.write(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    process.stderr.write('[ERROR] Could not encode or decode the API key.\n');
    process.exit(1);
  }
});
