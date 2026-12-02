import { MULTIPLE_PROJECTS } from "./constants";
import type { RecordingMeta } from "./types";

/** 檔名不能用的字元與空白換成 -，中文保留；空白的話用「未命名」 */
export function toFileNamePart(text: string): string {
  return text.trim().replace(/[\\/:*?"<>|\s]+/g, "-") || "未命名";
}

/** 本地時間，例如 20261126-1530 */
export function toFileNameTime(time: string | number | Date): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/** 單段下載的檔名：<專案>-<操作情境>-<停止時間 yyyyMMdd-HHmm>.json */
export function fileNameOf(meta: Pick<RecordingMeta, "project" | "name" | "stoppedAt">): string {
  return `${toFileNamePart(meta.project)}-${toFileNamePart(meta.name)}-${toFileNameTime(meta.stoppedAt)}.json`;
}

/** 多段打包的 zip 檔名：<專案>-錄製-<時間>.zip；有多個專案時 <專案> 用「多個專案」 */
export function zipFileName(metas: Array<Pick<RecordingMeta, "project">>, now: string | number | Date): string {
  const projects = new Set(metas.map((meta) => meta.project));
  const project = projects.size > 1 ? MULTIPLE_PROJECTS : [...projects][0] ?? "";
  return `${toFileNamePart(project)}-錄製-${toFileNameTime(now)}.zip`;
}

/** zip 裡同名的檔案（同一分鐘停止、名稱相同）依序加上 -2、-3，避免互相覆蓋 */
export function uniqueFileNames(names: string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let i = 2; taken.has(candidate); i++) candidate = `${base}-${i}${ext}`;
    taken.add(candidate);
    return candidate;
  });
}
