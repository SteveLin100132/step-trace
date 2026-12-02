import { useEffect, useSyncExternalStore } from "react";
import { formatRoute, parseRoute, RECORDINGS_ROUTE, type ManagerRoute } from "@/lib/manager";

/**
 * 小視窗的 hash 路由。路由格式見 `@/lib/manager/route`。
 *
 * - 換畫面：`navigate({ name: "replay", recordingId, t })`，或 `<a href={routeHref(route)}>`。
 * - service worker 收到 openManager 時會把分頁網址換成新的 hash，這裡收到 hashchange 就跟著換。
 */

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const getHash = () => window.location.hash;

/** 目前的路由；看不懂的 hash 會被換成 `#/recordings`（不留在上一頁的歷史裡） */
export function useHashRoute(): ManagerRoute {
  const hash = useSyncExternalStore(subscribe, getHash);
  const parsed = parseRoute(hash);
  const canonical = parsed ? formatRoute(parsed) : null;

  useEffect(() => {
    // 補上或修正 hash（例如直接開 manager.html、或 `#/replay/x?t=abc`），網址列和 openManager 才一致
    if (canonical === null) navigate(RECORDINGS_ROUTE, { replace: true });
    else if (canonical !== hash) navigate(parseRoute(canonical)!, { replace: true });
  }, [canonical, hash]);

  return parsed ?? RECORDINGS_ROUTE;
}

/** 換畫面。`replace` 時不留歷史（瀏覽器的上一頁不會回到原本的畫面） */
export function navigate(route: ManagerRoute, options: { replace?: boolean } = {}): void {
  const hash = formatRoute(route);
  if (window.location.hash === hash) return;
  if (options.replace) {
    history.replaceState(history.state, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = hash;
  }
}

/** `<a href>` 用的網址（同一頁的 hash） */
export function routeHref(route: ManagerRoute): string {
  return formatRoute(route);
}
