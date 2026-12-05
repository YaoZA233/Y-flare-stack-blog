import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Music2 } from "lucide-react";
import { blogConfig } from "@/blog.config";
import { Button } from "@/components/ui/button";
import { siteConfigQuery } from "@/features/config/queries";
import { m } from "@/paraglide/messages";

const PLAYLIST_STYLE_ID = "blog-nmp-playlist-flow";

function observePlayerHeight(player: HTMLElement) {
  let resizeObserver: ResizeObserver | undefined;
  let mutationObserver: MutationObserver | undefined;

  const observeRoot = () => {
    const root = player.querySelector<HTMLElement>(".nmpv3-player");
    if (!root) return false;

    const syncHeight = () => {
      player.style.height = `${root.getBoundingClientRect().height}px`;
    };
    resizeObserver = new ResizeObserver(syncHeight);
    resizeObserver.observe(root);
    syncHeight();
    return true;
  };

  if (!observeRoot()) {
    mutationObserver = new MutationObserver(() => {
      if (observeRoot()) mutationObserver?.disconnect();
    });
    mutationObserver.observe(player, { childList: true, subtree: true });
  }

  return () => {
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
  };
}

function installPlaylistStyles() {
  if (document.getElementById(PLAYLIST_STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = PLAYLIST_STYLE_ID;
  style.textContent = `
    nmp-player.blog-netease-player .nmpv3-playlist-panel {
      display: none;
      position: static !important;
      inset: auto !important;
      width: 100%;
      margin-top: 0;
      background: inherit;
      transform: none !important;
      clip-path: none !important;
    }

    nmp-player.blog-netease-player .nmpv3-player.nmpv3-playlist-open .nmpv3-playlist-panel {
      display: flex;
      margin-top: 0.5rem;
    }
  `;
  document.head.appendChild(style);
}

export function NeteasePlaylist() {
  const playerRef = useRef<HTMLDivElement>(null);
  const [loadError, setLoadError] = useState(false);
  const [autoplayPrompt, setAutoplayPrompt] = useState(false);
  const stopObservingPlayer = useRef<(() => void) | null>(null);
  const { data: siteConfig } = useQuery(siteConfigQuery);
  const playlistId =
    siteConfig?.music.playlistId ?? blogConfig.music.playlistId;

  useEffect(() => {
    let active = true;
    let autoplayTimer: number | undefined;
    setLoadError(false);
    setAutoplayPrompt(false);

    void import("netease-mini-player-v3/auto")
      .then(() => {
        if (!active || !playerRef.current) return;

        installPlaylistStyles();

        const player = document.createElement("nmp-player");
        player.className = "blog-netease-player";
        player.setAttribute("playlist-id", playlistId);
        player.setAttribute("api-base-url", "/api/netease");
        player.setAttribute("layout", "compact");
        player.setAttribute("theme", "auto");
        player.setAttribute("palette", "azure");
        player.setAttribute("scale", "auto");
        player.setAttribute("playlist", "true");
        player.setAttribute("lyric", "true");
        player.setAttribute("autoplay", "true");
        player.addEventListener("nmpv3:play", () => {
          window.clearTimeout(autoplayTimer);
          if (active) setAutoplayPrompt(false);
        });
        playerRef.current.replaceChildren(player);
        stopObservingPlayer.current = observePlayerHeight(player);
        autoplayTimer = window.setTimeout(() => {
          const current = player as HTMLElement & {
            getState?: () => { isPlaying: boolean } | null;
          };
          if (active && !current.getState?.()?.isPlaying)
            setAutoplayPrompt(true);
        }, 10_000);
      })
      .catch((error: unknown) => {
        console.error("Failed to load NeteaseMiniPlayer v3", error);
        if (active) setLoadError(true);
      });

    return () => {
      active = false;
      window.clearTimeout(autoplayTimer);
      stopObservingPlayer.current?.();
      stopObservingPlayer.current = null;
      playerRef.current?.replaceChildren();
    };
  }, [playlistId]);

  const startPlayback = () => {
    const player = playerRef.current?.querySelector("nmp-player") as
      | (HTMLElement & {
          play?: () => Promise<void>;
          getState?: () => { isPlaying: boolean } | null;
        })
      | undefined;
    if (!player?.play) return;
    void player
      .play()
      .then(() => setAutoplayPrompt(!player.getState?.()?.isPlaying))
      .catch(() => setAutoplayPrompt(true));
  };

  return (
    <section className="fuwari-card-base min-w-0 p-4">
      <h2 className="fuwari-text-90 mb-3 flex items-center gap-2 text-base font-semibold">
        <Music2 size={18} aria-hidden="true" />
        网易云音乐
      </h2>
      <div ref={playerRef} className="min-w-0 max-w-full" />
      {loadError && (
        <p className="fuwari-text-50 text-sm" role="status">
          播放器暂时无法加载。
        </p>
      )}
      {autoplayPrompt && !loadError && (
        <p
          className="fuwari-text-50 mt-3 flex flex-wrap items-center gap-2 text-sm"
          role="status"
        >
          <span>{m.settings_site_music_autoplay_blocked()}</span>
          <Button size="sm" variant="text" onClick={startPlayback}>
            {m.settings_site_music_autoplay_button()}
          </Button>
        </p>
      )}
    </section>
  );
}
