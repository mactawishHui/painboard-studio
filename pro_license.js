// Painboard Studio Offline ECDSA P-256 License Verification Module (Zero Backend).
// Reuses CA-001 Web Crypto architecture; private key stays strictly offline.

export const PAINBOARD_CONFIG = {
  // Replace with your live 面包多 product URL before publishing
  checkoutUrl: 'https://mianbaoduo.com/',
  earlyBirdPriceCny: '¥19.9',
  standardPriceCny: '¥29.9'
};

// Replace x/y after running `node scripts/keygen.mjs --init` locally on your machine.
export const PUBLIC_JWK = {
  key_ops: ['verify'],
  ext: true,
  kty: 'EC',
  crv: 'P-256',
  x: 'SsGf-N8ABs_XzK1Hl45zpNHrXETENxitqNt-vJae7aI',
  y: 'SR4Co0RtICIx5H8E1EIIVuMNByckj1CFjpaW7DHQO7s'
};

const STORAGE_KEY = 'painboard_studio_pro_license_v1';
const subtle = globalThis.crypto.subtle;

function fromBase64Url(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

let cachedVerifyKey = null;
async function getVerifyKey(jwk = PUBLIC_JWK) {
  if (jwk === PUBLIC_JWK && cachedVerifyKey) return cachedVerifyKey;
  const key = await subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  if (jwk === PUBLIC_JWK) cachedVerifyKey = key;
  return key;
}

export async function verifyProLicense(rawKey, publicJwk = PUBLIC_JWK) {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed.startsWith('PBRD-PRO-')) return { valid: false, reason: 'format' };
  const body = trimmed.slice('PBRD-PRO-'.length);
  const dot = body.indexOf('.');
  if (dot <= 0 || dot === body.length - 1) return { valid: false, reason: 'format' };
  const payloadB64 = body.slice(0, dot);
  const sigB64 = body.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(payloadB64) || !/^[A-Za-z0-9_-]+$/.test(sigB64)) {
    return { valid: false, reason: 'encoding' };
  }
  try {
    const key = await getVerifyKey(publicJwk);
    const sig = fromBase64Url(sigB64);
    const ok = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sig,
      new TextEncoder().encode(payloadB64)
    );
    if (!ok) return { valid: false, reason: 'signature' };
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
    if (payload?.p !== 'pro' || !payload?.i) return { valid: false, reason: 'payload' };
    return { valid: true, plan: 'pro', id: String(payload.i), issuedAt: Number(payload.t || 0), key: trimmed };
  } catch {
    return { valid: false, reason: 'error' };
  }
}

export async function loadProState(storage = globalThis.localStorage, publicJwk = PUBLIC_JWK) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return { pro: false, id: null };
    const res = await verifyProLicense(raw, publicJwk);
    return res.valid ? { pro: true, id: res.id, issuedAt: res.issuedAt } : { pro: false, id: null };
  } catch {
    return { pro: false, id: null };
  }
}

export async function activateProLicense(rawKey, storage = globalThis.localStorage, publicJwk = PUBLIC_JWK) {
  const res = await verifyProLicense(rawKey, publicJwk);
  if (!res.valid) return res;
  storage?.setItem(STORAGE_KEY, res.key);
  return { ...res, pro: true };
}

export function deactivateProLicense(storage = globalThis.localStorage) {
  storage?.removeItem(STORAGE_KEY);
  return { pro: false, id: null };
}
