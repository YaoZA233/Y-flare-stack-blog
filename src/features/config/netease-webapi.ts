const NETEASE_ORIGIN = "https://music.163.com";
const BASE62 = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const PRESET_KEY = "0CoJUm6Qyw8W8jud";
const AES_IV = new TextEncoder().encode("0102030405060708");
const RSA_MODULUS = BigInt(
  "0xe0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7",
);
const RSA_EXPONENT = 0x10001n;
const encoder = new TextEncoder();

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function modularExponentiation(
  base: bigint,
  exponent: bigint,
  modulus: bigint,
) {
  let result = 1n;
  let factor = base % modulus;
  let remaining = exponent;
  while (remaining > 0n) {
    if (remaining & 1n) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
    remaining >>= 1n;
  }
  return result;
}

function randomSecretKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => BASE62[byte % BASE62.length]).join("");
}

function encryptRsaSecret(secret: string) {
  const reversed = encoder.encode(secret.split("").reverse().join(""));
  const encrypted = modularExponentiation(
    BigInt(`0x${bytesToHex(reversed)}`),
    RSA_EXPONENT,
    RSA_MODULUS,
  );
  return encrypted.toString(16).padStart(256, "0");
}

async function encryptAesCbc(value: Uint8Array, keyValue: string) {
  const input = new Uint8Array(value.byteLength);
  input.set(value);
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(keyValue),
    { name: "AES-CBC" },
    false,
    ["encrypt"],
  );
  return new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-CBC", iv: AES_IV }, key, input),
  );
}

async function encryptWeapi(data: Record<string, string | boolean>) {
  const secretKey = randomSecretKey();
  const first = await encryptAesCbc(
    encoder.encode(JSON.stringify(data)),
    PRESET_KEY,
  );
  const second = await encryptAesCbc(
    encoder.encode(bytesToBase64(first)),
    secretKey,
  );
  return {
    params: bytesToBase64(second),
    encSecKey: encryptRsaSecret(secretKey),
  };
}

function normalizeCookie(cookie: string) {
  const values = new Map<string, string>();
  for (const part of cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name) continue;
    values.set(name, part.slice(separator + 1).trim());
  }
  return {
    cookie: Array.from(values, ([name, value]) => `${name}=${value}`).join(
      "; ",
    ),
    csrfToken: values.get("__csrf") ?? "",
  };
}

function hasPlayableUrl(payload: unknown) {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("code" in payload) ||
    payload.code !== 200 ||
    !("data" in payload) ||
    !Array.isArray(payload.data)
  ) {
    return false;
  }
  return payload.data.some(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      "url" in item &&
      typeof item.url === "string" &&
      item.url.length > 0,
  );
}

function diagnosticPayloadShape(payload: unknown) {
  if (payload === null) return { payloadType: "null", payloadKeys: [] };
  if (Array.isArray(payload))
    return { payloadType: "array", payloadKeys: [] };
  if (typeof payload !== "object")
    return { payloadType: typeof payload, payloadKeys: [] };
  return { payloadType: "object", payloadKeys: Object.keys(payload) };
}

export async function fetchAuthenticatedSongUrl(
  id: string,
  level: string,
  cookie: string,
): Promise<Response | null> {
  const normalizedCookie = normalizeCookie(cookie);
  if (id === "1309915266") {
    try {
      const accountRequest = await encryptWeapi({
        csrf_token: normalizedCookie.csrfToken,
      });
      const accountResponse = await fetch(
        new URL("/weapi/w/nuser/account/get", NETEASE_ORIGIN),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Cookie: normalizedCookie.cookie,
            Origin: NETEASE_ORIGIN,
            Referer: `${NETEASE_ORIGIN}/`,
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          },
          body: new URLSearchParams(accountRequest),
        },
      );
      const accountPayload: unknown = await accountResponse
        .json()
        .catch(() => null);
      const account =
        typeof accountPayload === "object" &&
        accountPayload !== null &&
        "account" in accountPayload &&
        typeof accountPayload.account === "object" &&
        accountPayload.account !== null
          ? accountPayload.account
          : null;
      const profile =
        typeof accountPayload === "object" &&
        accountPayload !== null &&
        "profile" in accountPayload &&
        typeof accountPayload.profile === "object" &&
        accountPayload.profile !== null
          ? accountPayload.profile
          : null;
      console.info(
        JSON.stringify({
          diagnostic: "Netease account diagnostic",
          hasMusicU: normalizedCookie.cookie
            .split("; ")
            .some((part) => part.startsWith("MUSIC_U=")),
          hasCsrfToken: Boolean(normalizedCookie.csrfToken),
          status: accountResponse.status,
          contentType: accountResponse.headers.get("content-type"),
          ...diagnosticPayloadShape(accountPayload),
          code:
            typeof accountPayload === "object" &&
            accountPayload !== null &&
            "code" in accountPayload
              ? accountPayload.code
              : null,
          hasAccount: account !== null,
          accountVipType:
            account && "vipType" in account ? account.vipType : null,
          profileVipType:
            profile && "vipType" in profile ? profile.vipType : null,
        }),
      );
    } catch {
      console.info(
        JSON.stringify({
          diagnostic: "Netease account diagnostic",
          requestFailed: true,
        }),
      );
    }
  }
  const encrypted = await encryptWeapi({
    ids: `[${id}]`,
    level,
    encodeType: "flac",
    csrf_token: normalizedCookie.csrfToken,
    e_r: false,
  });
  const body = new URLSearchParams(encrypted);
  const response = await fetch(
    new URL("/weapi/song/enhance/player/url/v1", NETEASE_ORIGIN),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: normalizedCookie.cookie,
        Origin: NETEASE_ORIGIN,
        Referer: `${NETEASE_ORIGIN}/`,
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
      body,
    },
  );
  if (!response.ok) return null;

  const payload: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (id === "1309915266") {
    const data =
      typeof payload === "object" &&
      payload !== null &&
      "data" in payload &&
      Array.isArray(payload.data)
        ? payload.data
        : null;
    const item =
      data?.[0] && typeof data[0] === "object" ? data[0] : null;
    const trial =
      item && "freeTrialInfo" in item &&
      typeof item.freeTrialInfo === "object" &&
      item.freeTrialInfo !== null
        ? item.freeTrialInfo
        : null;
    console.info(
      JSON.stringify({
        diagnostic: "Netease song URL diagnostic",
        status: response.status,
        contentType: response.headers.get("content-type"),
        ...diagnosticPayloadShape(payload),
        code:
          typeof payload === "object" &&
          payload !== null &&
          "code" in payload
            ? payload.code
            : null,
        dataCount: data?.length ?? 0,
        hasPlayableUrl:
          item && "url" in item && typeof item.url === "string",
        level: item && "level" in item ? item.level : null,
        time: item && "time" in item ? item.time : null,
        payed: item && "payed" in item ? item.payed : null,
        freeTrialEnd:
          trial && "end" in trial ? trial.end : null,
      }),
    );
  }
  if (!hasPlayableUrl(payload)) return null;

  return new Response(response.body, {
    status: response.status,
    headers: {
      ...(response.headers.get("content-type")
        ? { "content-type": response.headers.get("content-type")! }
        : {}),
      "Cache-Control": "private, no-store",
    },
  });
}
