


import crypto from 'node:crypto';

const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uDec = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

function hkdf(salt, ikm, info, len) {
  const prk = hmac(salt, ikm);
  return hmac(prk, Buffer.concat([Buffer.from(info), Buffer.from([1])])).subarray(0, len);
}


export function generateVapidKeys() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const pubPoint = Buffer.concat([Buffer.from([4]), b64uDec(jwk.x), b64uDec(jwk.y)]);
  return { publicKey: b64u(pubPoint), privateJwk: jwk };
}


export function encryptPayload(payloadStr, uaPublicB64u, authB64u) {
  const uaPublic = b64uDec(uaPublicB64u);
  const authSecret = b64uDec(authB64u);
  const eph = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ephJwk = eph.privateKey.export({ format: 'jwk' });
  const asPublic = Buffer.concat([Buffer.from([4]), b64uDec(ephJwk.x), b64uDec(ephJwk.y)]);
  const uaKey = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(uaPublic.subarray(1, 33)), y: b64u(uaPublic.subarray(33, 65)) },
    format: 'jwk',
  });
  const sharedSecret = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: uaKey });
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'binary'), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, sharedSecret, keyInfo, 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0', 'binary'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0', 'binary'), 12);
  const plaintext = Buffer.concat([Buffer.from(payloadStr, 'utf8'), Buffer.from([2])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.from([0, 0, 0x10, 0]);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, enc]);
}


export function vapidAuthHeader(endpoint, vapid, subject) {
  const aud = new URL(endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  const enc = o => b64u(Buffer.from(JSON.stringify(o)));
  const signingInput = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud, exp: now + 12 * 3600, sub: subject });
  const key = crypto.createPrivateKey({ key: vapid.privateJwk, format: 'jwk' });
  const sig = crypto.sign('SHA256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + signingInput + '.' + b64u(sig) + ', k=' + vapid.publicKey;
}


export async function sendPush(sub, payloadStr, vapid, subject) {
  const body = encryptPayload(payloadStr, sub.keys.p256dh, sub.keys.auth);
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidAuthHeader(sub.endpoint, vapid, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
    },
    body,
  });
  return r.status;
}
