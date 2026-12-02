import * as React from "react";
import { ArrowLeft, ArrowRight, Download, Eye, EyeOff, Globe, HardDrive, Laptop, Package, Play, Search, Square, SquareCheck, Trash2, CircleDot } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button, TextLink } from "@/components/ui/button";
import { Checkbox, CheckboxField } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Field, Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SimpleTooltip } from "@/components/ui/tooltip";
import {
  Bib,
  BibScenario,
  BibTag,
  Checkpoints,
  Chip,
  ClockBoard,
  ConfirmDeleteDialog,
  DropZone,
  EventMark,
  EventStrip,
  LiveIndicator,
  MarkLegend,
  Notice,
  RecordingList,
  RecordingRow,
  SectionHeader,
  type CheckpointItem,
  type CheckpointsView,
  type StripMark,
} from "@/components/steptrace";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// 範例資料（取自 .impeccable/design/mockups）
// ---------------------------------------------------------------------------
const s = (sec: number) => sec * 1000;

const LEAVE: CheckpointItem[] = [
  { id: "l1", offset: 0, tag: "recording-start", level: 1, label: "開始錄製", detail: "請假申請", station: { name: "請假申請", path: "/leave/new" } },
  { id: "l2", offset: s(21), tag: "role", level: 2, label: "切換角色：員工 → 主管" },
  { id: "l3", offset: s(48), tag: "page", level: 1, label: "頁面：待簽核清單", detail: "/approvals", station: { name: "待簽核清單", path: "/approvals" } },
  { id: "l4", offset: s(90), tag: "action", level: 3, label: "動作：核准申請" },
  { id: "l5", offset: s(112), tag: "scenario", level: 2, label: "情境：假期餘額不足" },
  { id: "l6", offset: s(123), tag: "reset", level: 3, label: "重設資料" },
  { id: "l7", offset: s(129), tag: "page", level: 1, label: "頁面：申請紀錄", detail: "/leave/history", station: { name: "申請紀錄", path: "/leave/history" } },
];

const REPLAY: CheckpointItem[] = [
  LEAVE[0]!,
  LEAVE[1]!,
  LEAVE[2]!,
  { id: "r4", offset: s(88), tag: "scenario", level: 2, label: "情境：假期餘額不足" },
  { id: "r5", offset: s(90), tag: "action", level: 3, label: "動作：核准申請" },
  { id: "r6", offset: s(123), tag: "reset", level: 3, label: "重設資料" },
  LEAVE[6]!,
];

const REVIEW: CheckpointItem[] = [
  { id: "v1", offset: 0, tag: "recording-start", level: 1, label: "開始錄製", detail: "首頁", station: { name: "首頁", path: "hr-staging.example.com/" } },
  { id: "v2", offset: s(12), tag: "page", level: 1, label: "頁面：登入", detail: "sso.example.com", station: { name: "登入", path: "sso.example.com/login" } },
  { id: "v3", offset: s(31), tag: "action", level: 3, label: "動作：使用測試帳號" },
  { id: "v4", offset: s(65), tag: "page", level: 1, label: "頁面：年度考核", detail: "/review/2026", station: { name: "年度考核", path: "hr-staging.example.com/review/2026" } },
  { id: "v5", offset: s(66), tag: "role", level: 2, label: "切換角色：員工" },
  { id: "v6", offset: s(80), tag: "scenario", level: 2, label: "情境：考核期間內" },
  { id: "v7", offset: s(220), tag: "page", level: 1, label: "頁面：填寫自評", detail: "/review/2026/self", station: { name: "填寫自評", path: "hr-staging.example.com/review/2026/self" } },
];

const pct = (list: [number, 1 | 2 | 3][]): StripMark[] => list.map(([p, level]) => ({ offset: p * 1000, level }));
const TABLE_ROWS = [
  { no: 44, name: "登入後到年度考核填寫自評", live: true, marks: pct([[0, 1], [12, 1], [22, 2], [30, 2], [58, 1], [70, 3]]), src: "live", feature: "review", role: "員工", time: "今天 16:52", len: "5 分 47 秒" },
  { no: 43, name: "員工申請請假後主管核准", sel: true, marks: pct([[0, 1], [14, 2], [32, 1], [52, 2], [62, 3], [76, 3], [90, 1]]), src: "本機", feature: "leave", role: "員工、主管", time: "16:40", len: "2 分 31 秒" },
  { no: 41, name: "首頁公告瀏覽", marks: pct([[0, 1]]), src: "本機", feature: "hr-staging.example.com", role: null, time: "09:12", len: "38 秒" },
  // 點很密：示範合併（同一秒內連續很多動作）
  { no: null, name: "薪資試算（密集事件，合併示範）", imported: true, marks: pct([[0, 1], [1, 3], [2, 3], [3, 2], [4, 3], [5, 3], [40, 1], [41, 3], [42, 3], [43, 3], [98, 1], [99, 3], [100, 3]]), src: "匯入", feature: "payroll", role: "人資", time: "11/28 10:05", len: "1 分 48 秒" },
] as const;

// ---------------------------------------------------------------------------
// 版面小工具
// ---------------------------------------------------------------------------
function Col({ title, note, children, width = 360 }: { title: string; note?: string; children: React.ReactNode; width?: number }) {
  return (
    <section className="shrink-0" style={{ width }}>
      <p className="mb-s2 ml-0.5 text-12 text-text-2">
        <b className="mr-1.5 font-bold text-text">{title}</b>
        {note}
      </p>
      {children}
    </section>
  );
}

function Panel({ children, host = "hr-staging.example.com" }: { children: React.ReactNode; host?: string }) {
  return (
    <div className="rounded-[10px] bg-ground px-s3 pb-s4 shadow-[0_1px_2px_rgba(22,28,40,0.08)]">
      <header className="flex h-11 items-center justify-between">
        <span className="flex items-center gap-s2 font-bold">
          <BrandMark className="size-[18px]" />
          StepTrace
        </span>
        <span className="inline-flex items-center gap-1 text-11 text-text-3">
          <Globe className="size-3.5" strokeWidth={1.75} aria-hidden />
          {host}
        </span>
      </header>
      {children}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card border border-line bg-paper p-s4">
      <h3 className="mb-s3 text-13 font-bold">{title}</h3>
      <div className="flex flex-wrap items-start gap-s3">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid w-full grid-cols-[120px_1fr] items-center gap-s3">
      <span className="text-11 text-text-3">{label}</span>
      <div className="flex flex-wrap items-center gap-s2">{children}</div>
    </div>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-s8 mb-s4 text-18 font-bold first:mt-0">{children}</h2>;
}

// ---------------------------------------------------------------------------
// 展示頁
// ---------------------------------------------------------------------------
export function Showcase() {
  const params = new URLSearchParams(location.search);
  const [listView, setListView] = React.useState<CheckpointsView>("list");
  const [routeView, setRouteView] = React.useState<CheckpointsView>("route");
  const [railView, setRailView] = React.useState<CheckpointsView>("list");
  const [railView2, setRailView2] = React.useState<CheckpointsView>("route");
  const [at, setAt] = React.useState("r5");
  const [speed, setSpeed] = React.useState<"1" | "2" | "4">("1");
  const [deleteOpen, setDeleteOpen] = React.useState(params.get("dialog") === "delete");
  const [bulkOpen, setBulkOpen] = React.useState(params.get("dialog") === "bulk");
  const [dialogOpen, setDialogOpen] = React.useState(params.get("dialog") === "plain");
  const [log, setLog] = React.useState("（點計時點、按鈕會顯示在這裡）");
  const [mask, setMask] = React.useState(true);

  return (
    <main className="min-h-screen bg-[#d9dfe8] p-s8">
      <header className="mb-s6 flex items-end gap-s4">
        <div className="grow">
          <h1 className="text-22 font-bold">元件展示</h1>
          <p className="text-13 text-text-3">只在開發模式出現。和 .impeccable/design/mockups/ 並排比對外觀。</p>
        </div>
        <p role="status" className="num max-w-md truncate rounded-control bg-paper px-s3 py-s2 text-12 text-text-2">
          {log}
        </p>
      </header>

      {/* ============ side panel ============ */}
      <H2>Side panel（對照 side-panel.html）</H2>
      <div className="flex items-start gap-s8 overflow-x-auto pb-s4">
        <Col title="待命" note="號碼布表單、提醒、最近的錄製、匯入">
          <Panel>
            <Bib band="新的一段" number={43}>
              <form className="grid gap-s3 px-s4 pt-s3 pb-s4" onSubmit={(e) => e.preventDefault()} aria-label="開始新的錄製">
                <Field label="操作情境名稱">
                  <Input placeholder="員工申請請假後主管核准" />
                </Field>
                <Field label="專案" hint="預設是網域，在 hr-staging.example.com 錄製時會自動帶入。">
                  <Input defaultValue="人資系統" />
                </Field>
                <CheckboxField
                  label="遮罩所有輸入"
                  description="密碼一律遮罩。在測試站錄假資料時可以取消。"
                  checked={mask}
                  onCheckedChange={(v) => setMask(v === true)}
                />
                <Button variant="primary" size="lg" type="submit">
                  <CircleDot aria-hidden />
                  開始錄製
                </Button>
              </form>
            </Bib>
            <div className="mt-s3 grid gap-s2">
              <Notice tone="warn" icon={<HardDrive aria-hidden />} action={{ label: "知道了", onClick: () => setLog("知道了") }}>
                錄製總容量超過 <b className="num">100 MB</b>。建議先匯出，再刪除不需要的錄製。
              </Notice>
            </div>
            <SectionHeader title="最近的錄製" meta="12 段 · 104.2 MB" />
            <RecordingList>
              <RecordingRow name="員工申請請假後主管核准" timeLabel="今天 16:40" durationLabel="2 分 31 秒" onReplay={() => setLog("回放 0043")} onDownload={() => setLog("下載 0043")} onDelete={() => setDeleteOpen(true)} />
              <RecordingRow name="新進員工建檔" timeLabel="11/29 16:40" durationLabel="4 分 12 秒" onReplay={() => setLog("回放")} onDownload={() => setLog("下載")} onDelete={() => setDeleteOpen(true)} />
              <RecordingRow name="薪資試算" imported timeLabel="11/28 10:05" durationLabel="1 分 48 秒" onReplay={() => setLog("回放")} onDownload={() => setLog("下載")} onDelete={() => setDeleteOpen(true)} />
            </RecordingList>
            <div className="mt-s3 flex justify-between text-12">
              <TextLink href="#">
                管理全部錄製（12）
                <ArrowRight aria-hidden />
              </TextLink>
              <TextLink href="#">
                <Package aria-hidden />
                全部匯出
              </TextLink>
            </div>
            <SectionHeader title="匯入" />
            <DropZone onFiles={(files) => setLog(`選了 ${files.length} 個檔案：${files.map((f) => f.name).join("、")}`)} />
            <div className="mt-s3 grid gap-s2">
              <Notice
                tone="warn"
                defaultExpanded
                details={["錯誤：notes.json：這個檔案不是 rrweb 的錄製檔。", "版本不同：舊版錄製.json 使用 rrweb 2.1.0，仍已加入。"]}
              >
                已加入 <b className="num">3</b> 段，<b className="num">1</b> 個錯誤，<b className="num">1</b> 段版本不同。
              </Notice>
            </div>
          </Panel>
        </Col>

        <Col title="沒填名稱" note="按下開始錄製但名稱空白">
          <Panel>
            <Bib band="新的一段" number={43}>
              <form className="grid gap-s3 px-s4 pt-s3 pb-s4" onSubmit={(e) => e.preventDefault()} aria-label="開始新的錄製">
                <Field label="操作情境名稱" error="請輸入操作情境名稱，清單和檔名都會用到。" errorId="e1">
                  <Input aria-invalid aria-describedby="e1" />
                </Field>
                <Button variant="primary" size="lg" type="submit">
                  <CircleDot aria-hidden />
                  開始錄製
                </Button>
              </form>
            </Bib>
          </Panel>
        </Col>

        <Col title="錄製中" note="計時點以列表顯示">
          <Panel>
            <Bib band="人資系統" number={43}>
              <BibScenario
                name="員工申請請假後主管核准"
                chips={
                  <>
                    <Chip>
                      <EyeOff aria-hidden />
                      遮罩所有輸入
                    </Chip>
                    <Chip>只錄這個分頁</Chip>
                  </>
                }
              />
            </Bib>
            <ClockBoard className="mt-s2" elapsedMs={s(133)} lastEvent="點擊「送出申請」" />
            <div className="mt-s2 flex gap-s2">
              <Button variant="primary" size="lg" className="flex-1">
                <Square aria-hidden />
                停止並存檔
              </Button>
              <Button size="lg" className="flex-1">
                <Play aria-hidden />
                回放目前
              </Button>
            </div>
            <Checkpoints items={LEAVE} view={listView} onViewChange={setListView} mode="live" onSelect={(i) => setLog(`跳到 ${i.offset / 1000} 秒：${i.label}`)} />
            <p className="mt-s3 text-11 text-text-3">點計時點會開啟回放，並跳到那個時間。</p>
          </Panel>
        </Col>

        <Col title="錄製中" note="計時點以路線顯示，換網域時路線不中斷">
          <Panel host="sso.example.com">
            <Bib band="人資系統" number={44}>
              <BibScenario
                name="登入後到年度考核填寫自評"
                chips={
                  <>
                    <Chip>
                      <Eye aria-hidden />
                      不遮罩輸入（密碼除外）
                    </Chip>
                    <Chip>只錄這個分頁</Chip>
                  </>
                }
              />
            </Bib>
            <ClockBoard className="mt-s2" elapsedMs={s(347)} lastEvent="輸入「自評內容」" />
            <div className="mt-s2 flex gap-s2">
              <Button variant="primary" size="lg" className="flex-1">
                <Square aria-hidden />
                停止並存檔
              </Button>
              <Button size="lg" className="flex-1">
                <Play aria-hidden />
                回放目前
              </Button>
            </div>
            <Checkpoints items={REVIEW} view={routeView} onViewChange={setRouteView} mode="live" summary="7 個 · 4 頁 · 2 個網域" onSelect={(i) => setLog(`跳到 ${i.offset / 1000} 秒：${i.label}`)} />
          </Panel>
        </Col>
      </div>

      {/* ============ replay ============ */}
      <H2>回放側欄（對照 replay.html）</H2>
      <div className="mb-s4 flex items-center gap-s4 rounded-card bg-paper px-s5 py-s3">
        <Button variant="ghost">
          <ArrowLeft aria-hidden />
          全部錄製
        </Button>
        <span className="h-7 w-px bg-line" />
        <BibTag number={43} size="md" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-18 leading-[1.3] font-bold">員工申請請假後主管核准</h3>
          <p className="flex items-center gap-s3 text-12 text-text-3">
            <span>人資系統</span>
            <span className="num">11/30 16:40 – 16:42 · 2 分 31 秒</span>
            <Chip>
              <EyeOff aria-hidden />
              遮罩所有輸入
            </Chip>
            <Chip>rrweb 2.2.2</Chip>
          </p>
        </div>
        <Button>
          <Download aria-hidden />
          下載 JSON
        </Button>
        <IconButton label="刪除這段錄製" tone="danger" onClick={() => setDeleteOpen(true)}>
          <Trash2 aria-hidden />
        </IconButton>
      </div>
      <div className="flex items-start gap-s8">
        <Col title="回放中：列表" note="目前位置用海軍淺底，點一下切換目前位置" width={340}>
          <aside className="border-l border-line bg-ground px-s4 pb-s4">
            <Checkpoints items={REPLAY} view={railView} onViewChange={setRailView} mode="playback" currentId={at} onSelect={(i) => setAt(i.id)} />
            <p className="mt-s2 text-11 text-text-3">點一下就跳到那個時間。功能和頁面都沒變的重複頁面事件不列出。</p>
            <MarkLegend className="mt-s3" />
          </aside>
        </Col>
        <Col title="回放中：路線" note="同一份資料，目前位置標在所屬車站" width={340}>
          <aside className="border-l border-line bg-ground px-s4 pb-s4">
            <Checkpoints items={REPLAY} view={railView2} onViewChange={setRailView2} mode="playback" currentId={at} onSelect={(i) => setAt(i.id)} />
            <MarkLegend className="mt-s3" />
          </aside>
        </Col>
        <Col title="沒有計時點" width={340}>
          <aside className="bg-ground px-s4 pb-s4">
            <Checkpoints items={[]} view="list" onViewChange={() => {}} />
          </aside>
        </Col>
      </div>

      {/* ============ recordings ============ */}
      <H2>管理頁（對照 recordings.html）</H2>
      <div className="grid gap-s4 rounded-card bg-ground p-s6">
        <div className="flex flex-wrap items-center gap-s2" role="search">
          <label className="relative w-70">
            <Search className="absolute top-2.5 left-2.5 size-4 text-text-3" strokeWidth={1.75} aria-hidden />
            <Input className="pl-[34px]" placeholder="搜尋操作情境" aria-label="搜尋操作情境" />
          </label>
          <Select defaultValue="all">
            <SelectTrigger aria-label="功能">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">功能：全部</SelectItem>
              <SelectItem value="leave">leave</SelectItem>
              <SelectItem value="review">review</SelectItem>
              <SelectItem value="none">未記錄</SelectItem>
            </SelectContent>
          </Select>
          <Select defaultValue="all">
            <SelectTrigger aria-label="來源">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">來源：全部</SelectItem>
              <SelectItem value="local">本機</SelectItem>
              <SelectItem value="import">匯入</SelectItem>
            </SelectContent>
          </Select>
          <Select>
            <SelectTrigger aria-label="角色">
              <SelectValue placeholder="角色（未選）" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="emp">員工</SelectItem>
              <SelectItem value="mgr">主管</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-s3 rounded-card border border-navy-line bg-navy-soft py-s2 pr-s2 pl-s4 font-medium text-navy" role="region" aria-label="已選取的錄製">
          <SquareCheck className="size-4" strokeWidth={1.75} aria-hidden />
          <span className="grow">
            已選 <span className="num">3</span> 段（只選目前篩選出來的錄製）
          </span>
          <Button>
            <Package aria-hidden />
            匯出所選（zip）
          </Button>
          <Button variant="danger" onClick={() => setBulkOpen(true)}>
            <Trash2 aria-hidden />
            刪除所選
          </Button>
        </div>
        <table className="w-full border-separate border-spacing-0 rounded-card border border-line bg-paper">
          <thead>
            <tr className="[&>th]:h-9 [&>th]:border-b [&>th]:border-line [&>th]:bg-paper-sunken [&>th]:px-s3 [&>th]:text-left [&>th]:text-12 [&>th]:font-medium [&>th]:text-text-3">
              <th className="w-11 rounded-tl-card pr-0">
                <Checkbox aria-label="全選目前篩選出來的錄製" checked="indeterminate" />
              </th>
              <th>操作情境</th>
              <th>計時點</th>
              <th>來源</th>
              <th>功能</th>
              <th>角色</th>
              <th>時間</th>
              <th>長度</th>
              <th className="w-21 rounded-tr-card" />
            </tr>
          </thead>
          <tbody>
            {TABLE_ROWS.map((r) => {
              const live = "live" in r && r.live;
              return (
                <tr
                  key={r.name}
                  className={cn(
                    "[&>td]:h-12 [&>td]:border-b [&>td]:border-ground [&>td]:px-s3 [&:last-child>td]:border-b-0",
                    live ? "[&>td]:bg-live-soft" : "sel" in r && r.sel ? "[&>td]:bg-navy-soft" : "hover:[&>td]:bg-row-hover",
                  )}
                >
                  <td className="pr-0">{live ? null : <Checkbox aria-label="選取" defaultChecked={"sel" in r && r.sel} />}</td>
                  <td>
                    <span className="flex items-center gap-s2">
                      <BibTag number={r.no} />
                      <b className="font-medium">{r.name}</b>
                      {"imported" in r && r.imported ? <Chip tone="import">匯入</Chip> : null}
                    </span>
                  </td>
                  <td>
                    <EventStrip marks={r.marks} duration={100_000} live={live} />
                  </td>
                  <td>
                    {live ? (
                      <LiveIndicator />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-12 text-text-2">
                        <Laptop className="size-3.5" strokeWidth={1.75} aria-hidden />
                        {r.src}
                      </span>
                    )}
                  </td>
                  <td>{r.feature}</td>
                  <td className={r.role ? undefined : "text-text-3"}>{r.role ?? "未記錄"}</td>
                  <td className="num">{r.time}</td>
                  <td className="num text-[15px] font-bold">{r.len}</td>
                  <td className="text-right whitespace-nowrap">
                    <IconButton label="回放" onClick={() => setLog(`回放 ${r.name}`)}>
                      <Play aria-hidden />
                    </IconButton>
                    {live ? null : (
                      <IconButton label="下載" onClick={() => setLog(`下載 ${r.name}`)}>
                        <Download aria-hidden />
                      </IconButton>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ============ 基本元件 ============ */}
      <H2>基本元件與狀態</H2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(520px,1fr))] gap-s4">
        <Group title="Button">
          <Row label="一般">
            <Button>取消</Button>
            <Button>
              <Download aria-hidden />
              下載 JSON
            </Button>
            <Button size="lg">大按鈕</Button>
            <Button disabled>停用</Button>
          </Row>
          <Row label="主要">
            <Button variant="primary">
              <Square aria-hidden />
              停止並存檔
            </Button>
            <Button variant="primary" size="lg">
              <CircleDot aria-hidden />
              開始錄製
            </Button>
            <Button variant="primary" disabled>
              停用
            </Button>
          </Row>
          <Row label="危險">
            <Button variant="danger">
              <Trash2 aria-hidden />
              刪除
            </Button>
            <Button variant="danger" disabled>
              停用
            </Button>
          </Row>
          <Row label="ghost">
            <Button variant="ghost">
              <ArrowLeft aria-hidden />
              全部錄製
            </Button>
            <Button variant="ghost" disabled>
              停用
            </Button>
          </Row>
          <Row label="文字連結">
            <TextLink href="#">
              管理全部錄製（12）
              <ArrowRight aria-hidden />
            </TextLink>
          </Row>
        </Group>

        <Group title="IconButton、Tooltip">
          <Row label="一般">
            <IconButton label="回放" onClick={() => setLog("回放")}>
              <Play aria-hidden />
            </IconButton>
            <IconButton label="下載" onClick={() => setLog("下載")}>
              <Download aria-hidden />
            </IconButton>
            <IconButton label="停用" disabled>
              <Download aria-hidden />
            </IconButton>
          </Row>
          <Row label="危險">
            <IconButton label="刪除" tone="danger" onClick={() => setDeleteOpen(true)}>
              <Trash2 aria-hidden />
            </IconButton>
          </Row>
          <Row label="提示（hover／聚焦）">
            <SimpleTooltip content="錄製總容量，含匯入">
              <Button variant="ghost">104.2 MB</Button>
            </SimpleTooltip>
          </Row>
        </Group>

        <Group title="Input、Field">
          <Row label="提示文字">
            <Input className="w-60" placeholder="員工申請請假後主管核准" />
          </Row>
          <Row label="有值">
            <Input className="w-60" defaultValue="人資系統" />
          </Row>
          <Row label="錯誤">
            <Input className="w-60" aria-invalid defaultValue="" placeholder="必填" />
          </Row>
          <Row label="停用">
            <Input className="w-60" disabled defaultValue="hr-staging.example.com" />
          </Row>
        </Group>

        <Group title="Checkbox">
          <Row label="狀態">
            <Checkbox aria-label="未勾選" />
            <Checkbox aria-label="已勾選" defaultChecked />
            <Checkbox aria-label="部分" checked="indeterminate" />
            <Checkbox aria-label="停用" disabled />
            <Checkbox aria-label="停用已勾選" disabled defaultChecked />
          </Row>
          <Row label="含說明">
            <CheckboxField label="遮罩所有輸入" description="密碼一律遮罩。" defaultChecked />
          </Row>
        </Group>

        <Group title="SegmentedControl">
          <Row label="計時點檢視">
            <SegmentedControl
              aria-label="計時點顯示方式"
              options={[
                { value: "list", label: "列表" },
                { value: "route", label: "路線" },
              ]}
              value={listView}
              onValueChange={setListView}
            />
          </Row>
          <Row label="播放速度（數字）">
            <SegmentedControl
              aria-label="播放速度"
              numeric
              options={[
                { value: "1", label: "1×" },
                { value: "2", label: "2×" },
                { value: "4", label: "4×" },
              ]}
              value={speed}
              onValueChange={setSpeed}
            />
          </Row>
        </Group>

        <Group title="Dialog、AlertDialog">
          <Row label="刪除一段">
            <Button variant="danger" onClick={() => setDeleteOpen(true)}>
              開啟刪除確認
            </Button>
          </Row>
          <Row label="批次刪除">
            <Button onClick={() => setBulkOpen(true)}>開啟批次刪除</Button>
          </Row>
          <Row label="一般對話框">
            <Button onClick={() => setDialogOpen(true)}>開啟對話框</Button>
          </Row>
        </Group>

        <Group title="Chip、EventMark、BibTag、錄製中">
          <Row label="標籤">
            <Chip>只錄這個分頁</Chip>
            <Chip tone="import">匯入</Chip>
            <Chip tone="warn">版本不同</Chip>
          </Row>
          <Row label="事件點">
            <EventMark level={1} />
            <EventMark level={2} />
            <EventMark level={3} />
            <MarkLegend />
          </Row>
          <Row label="編號">
            <BibTag number={43} />
            <BibTag number={null} />
            <BibTag number={43} size="md" />
          </Row>
          <Row label="錄製中">
            <LiveIndicator />
            <span className="rounded-control bg-board px-s3 py-s2">
              <LiveIndicator onBoard />
            </span>
          </Row>
        </Group>

        <Group title="Notice">
          <div className="grid w-full gap-s2">
            <Notice tone="warn" icon={<HardDrive aria-hidden />} action={{ label: "知道了", onClick: () => setLog("知道了") }}>
              錄製總容量超過 <b className="num">100 MB</b>。
            </Notice>
            <Notice tone="success">
              已存好「員工申請請假後主管核准」，長度 <b className="num">2 分 31 秒</b>。
            </Notice>
            <Notice tone="error" details={["notes.json：這個檔案不是 rrweb 的錄製檔。"]}>
              有 <b className="num">1</b> 個檔案無法匯入。
            </Notice>
          </div>
        </Group>

        <Group title="DropZone">
          <div className="grid w-full gap-s2">
            <DropZone onFiles={(f) => setLog(`選了 ${f.length} 個檔案`)} />
            <DropZone onFiles={() => {}} forceOver />
            <DropZone onFiles={() => {}} disabled hint="匯入中，請稍候。" />
          </div>
        </Group>

        <Group title="Bib（色帶與本體）">
          <Bib band="薪資系統" number={7} className="w-[336px]">
            <BibScenario label="操作情境" name="主管在月底前核准全部門加班申請並匯出報表" chips={<Chip>只錄這個分頁</Chip>} />
          </Bib>
        </Group>
      </div>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="刪除「員工申請請假後主管核准」？"
        onConfirm={() => setLog("已刪除")}
      />
      <ConfirmDeleteDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        title="刪除所選的 3 段錄製？"
        description={
          <>
            「員工申請請假後主管核准」「主管退回請假申請」「新進員工建檔」會被刪除，<b>刪除後無法復原</b>。如果之後還需要，請先匯出。
          </>
        }
        confirmLabel="刪除 3 段"
        secondary={{ label: "先匯出", icon: <Package aria-hidden />, onClick: () => setLog("先匯出") }}
        onConfirm={() => setLog("已刪除 3 段")}
      />
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent showCloseButton>
          <DialogTitle>錄製已停止</DialogTitle>
          <DialogDescription>這個分頁關閉了，錄到的內容已經存好。</DialogDescription>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="primary">知道了</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
