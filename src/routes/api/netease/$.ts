import { createFileRoute } from "@tanstack/react-router";
import { fetchAuthenticatedSongUrl } from "@/features/config/netease-webapi";

const API_BASE_URL = "https://api.hypcvgm.top/NeteaseMiniPlayer/nmp.php/";
const NETEASE_API_BASE_URL = "https://music.163.com";
const PLAYLIST_SONG_BATCH_SIZE = 200;

function jsonError(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNumericId(value: string | null): value is string {
  return value !== null && /^\d+$/.test(value);
}

function musicHeaders(cookie?: string) {
  return {
    Referer: "https://music.163.com/",
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

async function getPlaylistSongs(playlistId: string, cookie?: string) {
  const headers = musicHeaders(cookie);
  const playlistUrl = new URL("/api/v6/playlist/detail", NETEASE_API_BASE_URL);
  playlistUrl.searchParams.set("id", playlistId);

  const playlistResponse = await fetch(playlistUrl, { headers });
  if (!playlistResponse.ok) {
    throw new Error("Netease playlist service is unavailable.");
  }

  const playlistPayload: unknown = await playlistResponse.json();
  if (
    !isRecord(playlistPayload) ||
    playlistPayload.code !== 200 ||
    !isRecord(playlistPayload.playlist) ||
    !Array.isArray(playlistPayload.playlist.trackIds)
  ) {
    throw new Error("Netease playlist response is invalid.");
  }

  // The detail endpoint only includes the first ten songs in `tracks`.
  const trackIds = playlistPayload.playlist.trackIds.map((track) => {
    if (
      !isRecord(track) ||
      (typeof track.id !== "number" && typeof track.id !== "string")
    ) {
      throw new Error("Netease playlist contains an invalid track ID.");
    }

    const id = String(track.id);
    if (!isNumericId(id)) {
      throw new Error("Netease playlist contains an invalid track ID.");
    }
    return id;
  });

  const batches: string[][] = [];
  for (
    let index = 0;
    index < trackIds.length;
    index += PLAYLIST_SONG_BATCH_SIZE
  ) {
    batches.push(trackIds.slice(index, index + PLAYLIST_SONG_BATCH_SIZE));
  }

  const songBatches = await Promise.all(
    batches.map(async (ids) => {
      const songUrl = new URL("/api/song/detail", NETEASE_API_BASE_URL);
      songUrl.searchParams.set("ids", `[${ids.join(",")}]`);

      const response = await fetch(songUrl, { headers });
      if (!response.ok) {
        throw new Error("Netease song detail service is unavailable.");
      }

      const payload: unknown = await response.json();
      if (
        !isRecord(payload) ||
        payload.code !== 200 ||
        !Array.isArray(payload.songs)
      ) {
        throw new Error("Netease song detail response is invalid.");
      }
      return payload.songs;
    }),
  );

  const songsById = new Map<string, Record<string, unknown>>();
  for (const song of songBatches.flat()) {
    if (
      !isRecord(song) ||
      (typeof song.id !== "number" && typeof song.id !== "string")
    ) {
      throw new Error("Netease song detail response contains an invalid song.");
    }
    songsById.set(String(song.id), song);
  }

  const songs: Record<string, unknown>[] = [];
  for (const id of trackIds) {
    const song = songsById.get(id);
    if (!song) {
      throw new Error("Netease song details are incomplete.");
    }
    songs.push(song);
  }

  return songs;
}

async function handleNeteaseRequest(
  request: Request,
  playlistId?: string,
  cookie?: string,
) {
  const requestUrl = new URL(request.url);
  const path = requestUrl.pathname.slice("/api/netease/".length);
  const target = new URL(path, API_BASE_URL);

  switch (path) {
    case "playlist/track/all":
      if (!playlistId || requestUrl.searchParams.get("id") !== playlistId) {
        return jsonError(400, "Unsupported playlist.");
      }
      {
        try {
          const songs = await getPlaylistSongs(playlistId, cookie);
          return Response.json(
            { code: 200, songs },
            {
              headers: {
                "Cache-Control": cookie
                  ? "private, no-store"
                  : "public, max-age=300",
              },
            },
          );
        } catch (error) {
          console.error("Failed to load Netease playlist tracks", error);
          return jsonError(502, "Netease playlist tracks are unavailable.");
        }
      }
    case "song/detail": {
      const ids = requestUrl.searchParams.get("ids");
      if (!ids || ids.length > 2000 || !/^\d+(,\d+)*$/.test(ids)) {
        return jsonError(400, "Invalid song IDs.");
      }
      target.searchParams.set("ids", ids);
      if (cookie) {
        const officialUrl = new URL("/api/song/detail", NETEASE_API_BASE_URL);
        officialUrl.searchParams.set("ids", ids);
        const response = await fetch(officialUrl, {
          headers: musicHeaders(cookie),
        });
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
      break;
    }
    case "song/url/v1": {
      const id = requestUrl.searchParams.get("id");
      const level = requestUrl.searchParams.get("level");
      if (!isNumericId(id) || (level !== "exhigh" && level !== "standard")) {
        return jsonError(400, "Invalid song URL request.");
      }
      target.searchParams.set("id", id);
      target.searchParams.set("level", level);
      if (cookie) {
        try {
          const authenticated = await fetchAuthenticatedSongUrl(
            id,
            level,
            cookie,
          );
          if (authenticated) return authenticated;
          console.error(
            "Authenticated Netease song URL response had no playable URL; falling back without credentials.",
          );
        } catch (error) {
          console.error(
            "Authenticated Netease song URL request failed; falling back without credentials.",
            error,
          );
        }
      }
      break;
    }
    case "lyric": {
      const id = requestUrl.searchParams.get("id");
      if (!isNumericId(id)) {
        return jsonError(400, "Invalid song ID.");
      }
      target.searchParams.set("id", id);
      break;
    }
    default:
      return jsonError(404, "Unsupported Netease API endpoint.");
  }

  const upstream = await fetch(target);
  const contentType = upstream.headers.get("content-type");
  const headers = new Headers();
  if (contentType) headers.set("content-type", contentType);

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
}

export const Route = createFileRoute("/api/netease/$")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const path = new URL(request.url).pathname.slice(
          "/api/netease/".length,
        );
        if (
          path !== "playlist/track/all" &&
          path !== "song/url/v1" &&
          path !== "song/detail"
        ) {
          return handleNeteaseRequest(request);
        }

        const [{ createApiContext }, { getNeteaseCookie, getSiteConfig }] =
          await Promise.all([
            import("@/lib/orpc/create-context"),
            import("@/features/config/service/config.service"),
          ]);
        const apiContext = createApiContext(
          request.headers,
          context.env,
          context.executionCtx,
        );
        const [siteConfig, cookie] = await Promise.all([
          getSiteConfig(apiContext),
          getNeteaseCookie(apiContext),
        ]);
        return handleNeteaseRequest(
          request,
          siteConfig.music.playlistId,
          cookie || undefined,
        );
      },
    },
  },
});
