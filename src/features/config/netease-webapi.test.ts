import { afterEach, expect, it, vi } from "vitest";
import { fetchAuthenticatedSongUrl } from "./netease-webapi";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("base64-encodes the first AES layer before encrypting the WebAPI payload", async () => {
  const originalCrypto = globalThis.crypto;
  vi.stubGlobal("crypto", {
    getRandomValues: (bytes: Uint8Array) => bytes.fill(0),
    subtle: originalCrypto.subtle,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(
        JSON.stringify({
          code: 200,
          data: [{ id: 12345, url: "https://music.example/song.mp3" }],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    ),
  );

  await fetchAuthenticatedSongUrl(
    "12345",
    "exhigh",
    "MUSIC_U=fake-session; __csrf=fake-csrf",
  );

  const fetchMock = vi.mocked(fetch);
  const [, init] = fetchMock.mock.calls[0] ?? [];
  if (!(init?.body instanceof URLSearchParams))
    throw new Error("Expected a URL-encoded request body.");

  const decodeBase64 = (value: string): Uint8Array<ArrayBuffer> => {
    const binary = atob(value);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  };
  const decryptAesCbc = async (
    value: Uint8Array<ArrayBuffer>,
    keyValue: string,
  ) => {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(keyValue),
      { name: "AES-CBC" },
      false,
      ["decrypt"],
    );
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-CBC",
        iv: new TextEncoder().encode("0102030405060708"),
      },
      key,
      value,
    );
    return new TextDecoder().decode(plaintext);
  };

  const secondLayerBase64 = init.body.get("params");
  expect(secondLayerBase64).toBeTruthy();
  const secondLayer = decodeBase64(secondLayerBase64!);
  const firstLayerBase64 = await decryptAesCbc(secondLayer, "a".repeat(16));
  const firstLayer = decodeBase64(firstLayerBase64);
  const plaintext = await decryptAesCbc(
    firstLayer,
    "0CoJUm6Qyw8W8jud",
  );

  expect(JSON.parse(plaintext)).toEqual({
    ids: "[12345]",
    level: "exhigh",
    encodeType: "flac",
    csrf_token: "fake-csrf",
    e_r: false,
  });
});

it("sends authenticated song URL requests only to Netease and avoids shared caching", async () => {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          code: 200,
          data: [{ id: 12345, url: "https://music.example/song.mp3" }],
        }),
        {
          headers: { "content-type": "application/json" },
        },
      ),
  );
  vi.stubGlobal("fetch", fetchMock);

  const cookie = "MUSIC_U=fake-session; __csrf=fake-csrf";
  const response = await fetchAuthenticatedSongUrl("12345", "exhigh", cookie);
  expect(response).not.toBeNull();
  if (!response) throw new Error("Expected an authenticated song URL.");

  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBeInstanceOf(URL);
  if (!(url instanceof URL)) throw new Error("Expected a URL request.");
  expect(url.href).toBe(
    "https://music.163.com/weapi/song/enhance/player/url/v1",
  );
  expect(new Headers(init?.headers).get("cookie")).toBe(cookie);
  expect(new Headers(init?.headers).get("origin")).toBe(
    "https://music.163.com",
  );
  expect(new Headers(init?.headers).get("referer")).toBe(
    "https://music.163.com/",
  );
  if (!(init?.body instanceof URLSearchParams))
    throw new Error("Expected a URL-encoded request body.");
  const body = init.body;
  expect(body.get("params")).toBeTruthy();
  expect(body.get("encSecKey")).toMatch(/^[a-f0-9]{256}$/);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

it("deduplicates Cookie names and uses the last CSRF token", async () => {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          code: 200,
          data: [{ id: 12345, url: "https://music.example/song.mp3" }],
        }),
        { headers: { "content-type": "application/json" } },
      ),
  );
  vi.stubGlobal("fetch", fetchMock);

  await fetchAuthenticatedSongUrl(
    "12345",
    "exhigh",
    "MUSIC_U=fake-session; __csrf=stale-token; __csrf=current-token",
  );

  const [, init] = fetchMock.mock.calls[0] ?? [];
  expect(new Headers(init?.headers).get("cookie")).toBe(
    "MUSIC_U=fake-session; __csrf=current-token",
  );
});

it.each([
  ["empty response", new Response(null)],
  [
    "response without a playable URL",
    new Response(
      JSON.stringify({ code: 200, data: [{ id: 12345, url: null }] }),
    ),
  ],
])("returns null for an authenticated %s", async (_description, response) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response),
  );

  await expect(
    fetchAuthenticatedSongUrl(
      "12345",
      "exhigh",
      "MUSIC_U=fake-session; __csrf=fake-csrf",
    ),
  ).resolves.toBeNull();
});
