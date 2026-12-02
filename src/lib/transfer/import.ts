import {
  domainInfoOf,
  fingerprintOf,
  IMPORTED_PROJECT,
  parseRecordingFile,
  RRWEB_VERSION,
  startTimestampOf,
  summarize,
  type ImportedRecording,
  type ImportSummary,
  type RecordingMeta,
} from "@/lib/recording";
import { readEvents, readMetas, saveMeta, saveRecording } from "@/lib/storage";

/**
 * 匯入：一次多個 JSON 或 zip（選檔或拖曳都把 File 交給 importFiles）。
 * 每段加進清單並標示為匯入，不會覆蓋現有的錄製；開始時間和名稱相同的（指紋相同）略過。
 * 結果摘要的顯示在 side panel 和全部錄製頁。
 */

/** zip 解不開時的錯誤訊息 */
export const ZIP_BROKEN = "沒辦法解壓縮這個 zip。";
/** zip 裡沒有 JSON 時的錯誤訊息 */
export const ZIP_EMPTY = "zip 裡沒有 JSON 檔。";
/** 檔案讀不出來時的錯誤訊息 */
export const READ_FAILED = "讀取失敗。";

/** 要解析的一個錄製檔（zip 裡的每個 JSON 各一個） */
interface ImportEntry {
  /** 摘要裡顯示的名稱：一般檔案是檔名，zip 裡的是「zip 檔名 › JSON 檔名」 */
  fileName: string;
  /** 沒有 recording-start 時拿來當錄製名稱的檔名 */
  baseName: string;
  text: string;
}

function isZip(file: File): boolean {
  return /\.zip$/i.test(file.name);
}

/** 把選到的檔案攤平成要解析的錄製檔；zip 的錯誤直接記進摘要 */
async function collectEntries(files: readonly File[], summary: ImportSummary): Promise<ImportEntry[]> {
  const entries: ImportEntry[] = [];
  for (const file of files) {
    if (!isZip(file)) {
      try {
        entries.push({ fileName: file.name, baseName: file.name, text: await file.text() });
      } catch {
        summary.errors.push({ fileName: file.name, reason: READ_FAILED });
      }
      continue;
    }
    try {
      const { unzipSync, strFromU8 } = await import("fflate");
      const unzipped = unzipSync(new Uint8Array(await file.arrayBuffer()));
      // macOS 壓縮時會多一個 __MACOSX 資料夾，裡面不是錄製檔
      const jsons = Object.entries(unzipped).filter(
        ([name]) => /\.json$/i.test(name) && !name.startsWith("__MACOSX/"),
      );
      if (jsons.length === 0) summary.errors.push({ fileName: file.name, reason: ZIP_EMPTY });
      for (const [name, data] of jsons) {
        const baseName = name.split("/").pop() ?? name;
        entries.push({ fileName: `${file.name} › ${baseName}`, baseName, text: strFromU8(data) });
      }
    } catch {
      summary.errors.push({ fileName: file.name, reason: ZIP_BROKEN });
    }
  }
  return entries;
}

/** 清單裡已有的指紋；舊的錄製沒有 fingerprint，讀一次事件補上並存回 */
async function knownFingerprints(): Promise<Set<string>> {
  const known = new Set<string>();
  for (const meta of await readMetas()) {
    let fingerprint = meta.fingerprint;
    if (!fingerprint) {
      fingerprint = fingerprintOf(await readEvents(meta.id), meta.name);
      await saveMeta({ ...meta, fingerprint });
    }
    known.add(fingerprint);
  }
  return known;
}

/** 解析好的錄製檔 → 清單裡的一筆（標示匯入、沒有編號） */
export function importedMetaOf(
  parsed: ImportedRecording,
  baseName: string,
  id: string = `import-${crypto.randomUUID()}`,
): RecordingMeta {
  const { events } = parsed;
  // 沒有 recording-start 的檔案用檔名當名稱，功能、角色會是空的（畫面顯示「未記錄」）
  const name = parsed.name || baseName.replace(/\.json$/i, "");
  return {
    id,
    name,
    project: parsed.project || IMPORTED_PROJECT,
    startedAt: new Date(startTimestampOf(events)!).toISOString(),
    stoppedAt: new Date(events[events.length - 1]!.timestamp).toISOString(),
    ...summarize(events),
    // 任務 19：第一個頁面網址的網域（參考實作的錄製檔也有 Meta 的 href；都沒有時是未知網域）與網頁送的功能
    ...domainInfoOf(events),
    source: "imported",
    fingerprint: fingerprintOf(events, name),
  };
}

/**
 * 匯入錄製檔（JSON 或 zip，可以混在一起）。每段用 saveRecording 一次寫入（會廣播清單變動）。
 * 不會丟出錯誤：每個檔案的問題都列在回傳的摘要裡。
 */
export async function importFiles(files: Iterable<File> | ArrayLike<File>): Promise<ImportSummary> {
  const summary: ImportSummary = { added: [], duplicates: [], errors: [], versionMismatch: [] };
  const entries = await collectEntries(Array.from(files), summary);
  if (entries.length === 0) return summary;

  const known = await knownFingerprints();
  for (const entry of entries) {
    let parsed: ImportedRecording;
    try {
      parsed = parseRecordingFile(entry.text);
    } catch (error) {
      summary.errors.push({ fileName: entry.fileName, reason: error instanceof Error ? error.message : READ_FAILED });
      continue;
    }
    const meta = importedMetaOf(parsed, entry.baseName);
    if (known.has(meta.fingerprint!)) {
      summary.duplicates.push(entry.fileName);
      continue;
    }
    known.add(meta.fingerprint!);
    if (parsed.rrwebVersion && parsed.rrwebVersion !== RRWEB_VERSION) {
      summary.versionMismatch.push({ fileName: entry.fileName, rrwebVersion: parsed.rrwebVersion });
    }
    try {
      await saveRecording(meta, parsed.events);
    } catch {
      summary.errors.push({ fileName: entry.fileName, reason: "寫入失敗，可能是儲存空間不足。" });
      continue;
    }
    summary.added.push(meta.name);
  }
  return summary;
}
