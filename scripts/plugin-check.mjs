/**
 * 比對 .notecraft/plugins/ 已安裝的 NoteCraft plugin 與官方 store（registry.json）的版本。
 *
 *   node scripts/plugin-check.mjs
 *
 * - 有新版時列出來並以 exit code 1 結束；升級用 npm run plugin:update
 * - 需要連到 raw.githubusercontent.com；連不到時只提示，不視為失敗
 * - 只用 Node，macOS、Linux、Windows 都能執行
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REGISTRY_URL =
  "https://raw.githubusercontent.com/SteveLin100132/notecraft/main/plugins/registry.json";
const pluginsDir = join(process.cwd(), ".notecraft/plugins");

/**
 * 列出已安裝的 plugin 與版本。
 *
 * @returns {{ id: string, version: string }[]} 依資料夾名稱排序的清單
 */
const listInstalled = () =>
  (existsSync(pluginsDir) ? readdirSync(pluginsDir, { withFileTypes: true }) : [])
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const manifest = JSON.parse(
        readFileSync(join(pluginsDir, entry.name, "notecraft-plugin.json"), "utf8"),
      );
      return { id: entry.name, version: manifest.version };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

const installed = listInstalled();
if (installed.length === 0) {
  console.log("沒有安裝任何 plugin");
  process.exit(0);
}

let registry;
try {
  const res = await fetch(REGISTRY_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  registry = await res.json();
} catch (error) {
  console.warn(`無法取得官方 store（${error.message}），略過版本比對`);
  for (const p of installed) console.log(`  ${p.id} v${p.version}`);
  process.exit(0);
}

const latest = new Map((registry.plugins ?? []).map((p) => [p.id, p.version]));
let outdated = 0;
for (const p of installed) {
  const remote = latest.get(p.id);
  if (!remote) console.log(`  ${p.id} v${p.version}（官方 store 沒有這個 plugin）`);
  else if (remote === p.version) console.log(`✓ ${p.id} v${p.version}`);
  else {
    outdated += 1;
    console.log(`↑ ${p.id} v${p.version} → v${remote}`);
  }
}
if (outdated > 0) {
  console.log("\n有新版：npm run plugin:update");
  process.exit(1);
}
