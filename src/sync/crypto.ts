// The sync code and everything made from it (US-016, US-018).
//
// The code is 12 words from the standard BIP39 English list: 128 random bits
// plus a 4 bit checksum, so a mistyped word is almost always caught. HKDF
// (SHA-256) turns those bits into four separate values; none of them can be
// worked back to the code or to each other:
//   vault ID     where the server keeps the rows (sent to the server)
//   write token  proves a save is allowed (sent; the server stores its hash)
//   AES key      encrypts each row in the browser (never leaves it)
//   row ID key   HMAC that names rows, so the server sees no tab or item IDs

import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

export interface SyncKeys {
  vaultId: string;
  writeToken: string;
  aes: CryptoKey;
  rowKey: CryptoKey;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const SALT = enc.encode('helperpage sync v1');

const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');

// Lower case, single spaces; also accepts the words joined by hyphens (as in a link).
export function tidyWords(text: string) {
  return text
    .toLowerCase()
    .split(/[\s,\-]+/)
    .filter(Boolean)
    .join(' ');
}

export function newCode(): string {
  return entropyToMnemonic(crypto.getRandomValues(new Uint8Array(16)), wordlist);
}

// Why a typed code can't be used, or null when it can.
export function codeProblem(text: string): string | null {
  const words = tidyWords(text).split(' ').filter(Boolean);
  if (words.length !== 12) return `A sync code is 12 words; this has ${words.length}.`;
  const unknown = words.filter(w => !wordlist.includes(w));
  if (unknown.length) return `Not a sync code word: ${unknown.join(', ')}. Check the spelling.`;
  if (!validateMnemonic(words.join(' '), wordlist)) return "Those words don't make a valid code. Check for a word in the wrong place.";
  return null;
}

export const codeWords = (code: string) => tidyWords(code).split(' ');

export async function deriveKeys(code: string): Promise<SyncKeys> {
  return keysFrom(mnemonicToEntropy(tidyWords(code), wordlist), SALT);
}

// Vault ID, write token and keys from a code's random bits. The salt keeps
// board codes and shared tab codes apart: the same bits give different vaults.
async function keysFrom(entropy: Uint8Array, salt: Uint8Array): Promise<SyncKeys> {
  const base = await crypto.subtle.importKey('raw', entropy as BufferSource, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const bits = (info: string) =>
    crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode(info) }, base, 256);
  const [vault, token] = await Promise.all([bits('vault id'), bits('write token')]);
  const aes = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode('row encryption') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const rowKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode('row id') },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign']
  );
  return { vaultId: hex(vault), writeToken: hex(token), aes, rowKey };
}

// Shared tab codes (US-024): 10 words from the same list. 10 x 11 = 110 bits:
// 104 random bits (13 bytes) and a 6 bit checksum, the first 6 bits of the
// SHA-256 of those bytes. Not a BIP39 length, so it can't be mistaken for a
// board code, and the different salt keeps the vaults apart anyway.
export const SHARE_WORDS = 10;
const SHARE_SALT = enc.encode('helperpage shared tab v1');

async function checksum6(bytes: Uint8Array) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))[0] >> 2;
}

function bitsToWords(bytes: Uint8Array, check: number) {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  bits += check.toString(2).padStart(6, '0');
  const out: string[] = [];
  for (let i = 0; i < bits.length; i += 11) out.push(wordlist[parseInt(bits.slice(i, i + 11), 2)]);
  return out.join(' ');
}

function wordsToBits(words: string[]) {
  const bits = words.map(w => wordlist.indexOf(w).toString(2).padStart(11, '0')).join('');
  const bytes = new Uint8Array(13);
  for (let i = 0; i < 13; i++) bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  return { bytes, check: parseInt(bits.slice(104), 2) };
}

export async function newShareCode(): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(13));
  return bitsToWords(bytes, await checksum6(bytes));
}

// Why a typed shared tab code can't be used, or null when it can.
export async function shareCodeProblem(text: string): Promise<string | null> {
  const words = tidyWords(text).split(' ').filter(Boolean);
  if (words.length === 12) return "That's a 12 word board sync code. A shared tab code is 10 words.";
  if (words.length !== SHARE_WORDS) return `A shared tab code is 10 words; this has ${words.length}.`;
  const unknown = words.filter(w => !wordlist.includes(w));
  if (unknown.length) return `Not a code word: ${unknown.join(', ')}. Check the spelling.`;
  const { bytes, check } = wordsToBits(words);
  if ((await checksum6(bytes)) !== check) return "Those words don't make a valid code. Check for a word in the wrong place.";
  return null;
}

export async function deriveShareKeys(code: string): Promise<SyncKeys> {
  return keysFrom(wordsToBits(tidyWords(code).split(' ')).bytes, SHARE_SALT);
}

export async function rowIdFor(keys: SyncKeys, key: string) {
  return hex(await crypto.subtle.sign('HMAC', keys.rowKey, enc.encode(key)));
}

function toBase64(b: Uint8Array) {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// AES-256-GCM with a fresh 12 byte IV. The row ID is bound in as extra data,
// so a row's ciphertext can't be moved to another row.
export async function encryptRow(keys: SyncKeys, rowId: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(rowId) }, keys.aes, enc.encode(text))
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toBase64(out);
}

export async function decryptRow(keys: SyncKeys, rowId: string, data: string) {
  const all = fromBase64(data);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: enc.encode(rowId) },
    keys.aes,
    all.subarray(12)
  );
  return dec.decode(pt);
}
