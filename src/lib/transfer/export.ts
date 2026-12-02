import { fileNameOf, uniqueFileNames, zipFileName, type RecordingMeta } from "@/lib/recording";
import { readEvents } from "@/lib/storage";

/**
 * 匯出：單段下載成 JSON（內容就是 rrweb 事件陣列，和參考實作相同），多段打包成 zip。
 * 只產生 Blob 和檔名；按鈕、選取等介面在 side panel 和全部錄製頁。
 */

/** 匯出的檔案 */
export interface ExportFile {
  blob: Blob;
  fileName: string;
}

/** 單段錄製 → JSON 檔（<專案>-<操作情境>-<停止時間>.json） */
export async function exportJson(meta: RecordingMeta): Promise<ExportFile> {
  const events = await readEvents(meta.id);
  return {
    blob: new Blob([JSON.stringify(events)], { type: "application/json" }),
    fileName: fileNameOf(meta),
  };
}

/**
 * 多段錄製 → 一個 zip，每段一個 JSON。zip 裡同名的檔案加上 -2、-3；
 * zip 檔名是 <專案>-錄製-<時間>.zip，有多個專案時專案部分是「多個專案」。
 * fflate 只在這時才載入。沒有選任何錄製時丟出錯誤。
 */
export async function exportZip(metas: readonly RecordingMeta[], now: Date = new Date()): Promise<ExportFile> {
  if (metas.length === 0) throw new Error("沒有選擇要匯出的錄製。");
  const { zipSync, strToU8 } = await import("fflate");
  const names = uniqueFileNames(metas.map(fileNameOf));
  const files: Record<string, Uint8Array> = {};
  for (const [index, meta] of metas.entries()) {
    files[names[index]!] = strToU8(JSON.stringify(await readEvents(meta.id)));
  }
  const zipped = zipSync(files, { level: 6 });
  return {
    blob: new Blob([zipped as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
    fileName: zipFileName([...metas], now),
  };
}

/**
 * 用 <a download> 下載（不需要 downloads 權限）。只能在有 document 的頁面呼叫（side panel、管理頁），
 * service worker 不行。
 */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // 下載開始後才釋放，太早釋放有些瀏覽器會下載失敗
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

