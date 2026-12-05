import { afterEach, expect, it, vi } from "vitest";
import { fetchAuthenticatedSongUrl } from "./netease-webapi";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("sends authenticated song URL requests only to Netease and avoids shared caching", async () => {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ code: 200, data: [] }), {
        headers: { "content-type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);

  const cookie = "MUSIC_U=fake-session; __csrf=fake-csrf";
  const response = await fetchAuthenticatedSongUrl("12345", "exhigh", cookie);

  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBeInstanceOf(URL);
  if (!(url instanceof URL)) throw new Error("Expected a URL request.");
  expect(url.href).toBe(
    "https://music.163.com/weapi/song/enhance/player/url/v1",
  );
  expect(new Headers(init?.headers).get("cookie")).toBe(cookie);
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
