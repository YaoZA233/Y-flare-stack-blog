const encoder = new TextEncoder();
const COOKIE_CIPHER_VERSION = "v1";
const COOKIE_CIPHER_SALT = encoder.encode("flare-stack-blog:netease-cookie:v1");
const COOKIE_CIPHER_INFO = encoder.encode("system-config");

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function deriveCookieKey(secret: string) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: COOKIE_CIPHER_SALT,
      info: COOKIE_CIPHER_INFO,
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptNeteaseCookie(cookie: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await deriveCookieKey(secret),
    encoder.encode(cookie),
  );
  return `${COOKIE_CIPHER_VERSION}:${toBase64(iv)}:${toBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptNeteaseCookie(
  encryptedCookie: string,
  secret: string,
) {
  const [version, encodedIv, encodedCiphertext, ...extra] =
    encryptedCookie.split(":");
  if (
    version !== COOKIE_CIPHER_VERSION ||
    !encodedIv ||
    !encodedCiphertext ||
    extra.length > 0
  ) {
    throw new Error("Stored Netease cookie has an unsupported format.");
  }

  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(encodedIv) },
    await deriveCookieKey(secret),
    fromBase64(encodedCiphertext),
  );
  return new TextDecoder().decode(plaintext);
}
