/* =========================================================
   crypto.js — cifra dos dados publicados (AES-256-GCM + PBKDF2)
   Os dados só podem ser lidos com a palavra-passe.
   ========================================================= */
const Vault = (() => {
  const ITERATIONS = 600000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const toB64 = (buf) => {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

  async function deriveKey(password, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']
    );
  }

  /** Cifra um objeto → payload JSON-serializável. */
  async function encrypt(obj, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, ITERATIONS);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
    return { v: 1, kdf: 'PBKDF2-SHA256', iter: ITERATIONS, salt: toB64(salt), iv: toB64(iv), ct: toB64(ct) };
  }

  async function decryptWith(payload, key) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(payload.iv) }, key, fromB64(payload.ct));
    return JSON.parse(dec.decode(pt));
  }

  /** Decifra com a palavra-passe. Devolve { data, keyB64 } ou lança erro se estiver errada. */
  async function decrypt(payload, password) {
    const key = await deriveKey(password, fromB64(payload.salt), payload.iter);
    const data = await decryptWith(payload, key);
    return { data, keyB64: toB64(await crypto.subtle.exportKey('raw', key)) };
  }

  /** Decifra com uma chave guardada ("lembrar neste dispositivo"). */
  async function decryptWithKey(payload, keyB64) {
    const key = await crypto.subtle.importKey('raw', fromB64(keyB64), 'AES-GCM', false, ['decrypt']);
    return decryptWith(payload, key);
  }

  /**
   * Cifra com uma chave já derivada (mesmo salt/iterações → a palavra-passe continua igual).
   * Evita repetir o PBKDF2 (lento) a cada gravação.
   */
  async function encryptWithKey(obj, keyB64, salt, iter) {
    const key = await crypto.subtle.importKey('raw', fromB64(keyB64), 'AES-GCM', false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
    return { v: 1, kdf: 'PBKDF2-SHA256', iter, salt, iv: toB64(iv), ct: toB64(ct) };
  }

  return { encrypt, decrypt, decryptWithKey, encryptWithKey };
})();
