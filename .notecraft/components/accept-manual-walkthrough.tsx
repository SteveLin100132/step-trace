import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDownToLine, Check, ChevronLeft, ChevronRight, Flag } from "lucide-react";

/* 9 個重點照 docs/acceptance.md 開頭的清單；各節要手動的項目由原文統計（2026-12-02）。 */
type Item = { n: string | null; t: string };
type Section = { id: string; title: string; anchor: string; total: number; auto: number; manual: Item[]; notes: Item[] };

const SECTIONS: Section[] = [
  {
    "id": "0",
    "title": "準備",
    "total": 4,
    "auto": 1,
    "manual": [
      {
        "n": null,
        "t": "在專案目錄執行（Node 22）："
      },
      {
        "n": null,
        "t": "Chrome 打開 chrome://extensions，右上角開啟「開發人員模式」，按「載入未封裝項目」，選 .output/chrom…"
      },
      {
        "n": null,
        "t": "安裝或重新載入擴充功能之前就開著的分頁沒有 content script，要先重新整理才能錄，也才能在上面「網頁上」回放。"
      }
    ],
    "notes": [],
    "anchor": "0-準備"
  },
  {
    "id": "1",
    "title": "工具列小選單與 side panel（headless 測不到）",
    "total": 19,
    "auto": 9,
    "manual": [
      {
        "n": null,
        "t": "點工具列圖示：出現約 300px 寬的小選單，標題列有 StepTrace logo 與目前分頁網域，焦點在「操作情境名稱」。"
      },
      {
        "n": null,
        "t": "小選單的角色說明收在標籤旁的「?」：滑過或用 Tab 聚焦時出現提示，提示應該出現在「?」下方、不蓋住名稱欄位（headless 量測時視窗…"
      },
      {
        "n": null,
        "t": "遮罩在小選單是一行「遮罩所有輸入（密碼一律遮罩）」，整列都可以點。"
      },
      {
        "n": null,
        "t": "點「打開 StepTrace」：side panel 在目前視窗打開，小選單自動關閉。錄製中再點一次也一樣。"
      },
      {
        "n": null,
        "t": "點「匯入錄製檔」：side panel 打開並捲到匯入區，焦點在選檔按鈕；side panel 已經開著時也會捲過去。"
      },
      {
        "n": null,
        "t": "side panel 寬度拉到最窄（約 320px）與最寬：版面不破、沒有水平捲軸。"
      },
      {
        "n": null,
        "t": "side panel 最上面只有 Chrome 自己的「StepTrace」標題（釘選、關閉），下面是一條細的「目前分頁」資訊列：綠點「目前…"
      },
      {
        "n": null,
        "t": "資訊列右邊的「全部錄製」：開出獨立小視窗的全部錄製。"
      },
      {
        "n": null,
        "t": "換到其他分頁：資訊列的網域即時更新。"
      },
      {
        "n": null,
        "t": "開第二個 Chrome 視窗並打開它的 side panel：每個 side panel 只顯示自己視窗目前分頁的網域。"
      }
    ],
    "notes": [
      {
        "n": null,
        "t": "在真的小選單裡編輯時按 Esc——預期只取消編輯；Chrome 可能直接關掉整個小選單（不會儲存）。如果會關掉，請改用 ✕ 取消，並確認能不…"
      },
      {
        "n": null,
        "t": "白字、半透明底的輸入框在你的螢幕上看得清楚；空白時的提示字和真的輸入很像（為了對比度 AA，提示字是 95% 白），能不能分辨。"
      },
      {
        "n": null,
        "t": "改完名稱後打開 side panel，專案欄位已經是新名稱（兩邊即時同步）；錄製中的小選單色帶只顯示、不能點。"
      },
      {
        "n": null,
        "t": "灰色外觀與紅框閃一下的感覺是否合適。"
      },
      {
        "n": null,
        "t": "小選單裡打開角色選單時不會被小選單視窗切掉；角色選單接近底部打開時要往下捲才看得到是否可以接受。"
      },
      {
        "n": null,
        "t": "小選單裡角色選單開著時按 Esc——預期只關選單；Chrome 可能直接關掉整個小選單，請確認能不能接受。"
      },
      {
        "n": null,
        "t": "拖曳捲軸時是海軍藍（headless 截不到）。"
      },
      {
        "n": null,
        "t": "macOS「系統設定 → 外觀 → 顯示捲軸：自動」與「永遠」兩種設定下，真的 side panel 與小選單的捲軸都是上面的樣子（Chro…"
      }
    ],
    "anchor": "1-工具列小選單與-side-panelheadless-測不到"
  },
  {
    "id": "2",
    "title": "開始與停止錄製",
    "total": 8,
    "auto": 5,
    "manual": [
      {
        "n": null,
        "t": "在 side panel 輸入名稱、把專案改成好認的名字（例如「人資系統」），保留「遮罩所有輸入」，按「開始錄製」。"
      },
      {
        "n": null,
        "t": "下次在同一個網域開始時，剛才的角色出現在下拉選單與標籤最前面（角色記在起始分頁的網域：錄到一半換網域，下次在那個網域不會看到）。"
      },
      {
        "n": null,
        "t": "停止後再開始一段：專案名稱自動帶入上次在這個網域填的值；遮罩勾選框記住上次的選擇。"
      }
    ],
    "notes": [],
    "anchor": "2-開始與停止錄製"
  },
  {
    "id": "3",
    "title": "跨頁接續、SPA、CSP、iframe",
    "total": 7,
    "auto": 4,
    "manual": [
      {
        "n": null,
        "t": "一般網站：點連結換頁、按 F5 重新整理、按「上一頁」（bfcache）——每次載入後膠囊仍在，計時不歸零。"
      },
      {
        "n": null,
        "t": "快速連續換頁（DevTools Network 勾 Disable cache，連點幾個連結）：停止後回放，每一頁都在，沒有空白段。"
      },
      {
        "n": null,
        "t": "會在搜尋框每打一字就改網址的網站：計時點是否出現太多「頁面」站。記下網站與數量（決定要不要忽略只改查詢字串的換頁）。"
      }
    ],
    "notes": [],
    "anchor": "3-跨頁接續spacspiframe"
  },
  {
    "id": "4",
    "title": "遮罩",
    "total": 3,
    "auto": 2,
    "manual": [
      {
        "n": null,
        "t": "網頁元素有 rr-mask class 時，取消勾選也會遮罩。"
      }
    ],
    "notes": [],
    "anchor": "4-遮罩"
  },
  {
    "id": "5",
    "title": "浮動膠囊",
    "total": 7,
    "auto": 6,
    "manual": [
      {
        "n": null,
        "t": "在你常用、樣式很重的網站上看：膠囊外觀不被網頁樣式影響、不擋到重要按鈕。"
      }
    ],
    "notes": [],
    "anchor": "5-浮動膠囊"
  },
  {
    "id": "6",
    "title": "side panel 的最近的錄製",
    "total": 5,
    "auto": 5,
    "manual": [],
    "notes": [],
    "anchor": "6-side-panel-的最近的錄製"
  },
  {
    "id": "7",
    "title": "獨立小視窗（headless 測不到視窗行為）",
    "total": 8,
    "auto": 2,
    "manual": [
      {
        "n": null,
        "t": "從 side panel 按「管理全部錄製」：開出沒有分頁列和網址列的視窗，約 1100×720，置中。"
      },
      {
        "n": null,
        "t": "小視窗開著時，從小選單按「管理全部錄製」、從 side panel 按某段的「回放」：不會開第二個，原視窗到最前面並切到要的畫面。"
      },
      {
        "n": null,
        "t": "把小視窗最小化，再從 side panel 按「回放」：視窗還原。"
      },
      {
        "n": null,
        "t": "移動、調整大小 → 關掉 → 再開：位置和大小相同。請特別確認 macOS 上「只移動、不改大小」也會記住（若不會，記下來，要在頁面加補記）…"
      },
      {
        "n": null,
        "t": "有外接螢幕時：把小視窗拖到外接螢幕後關掉、拔掉外接螢幕再開 → 回到主螢幕預設位置。"
      },
      {
        "n": null,
        "t": "小視窗開著時到 chrome://serviceworker-internals 把 StepTrace 的 service worker …"
      }
    ],
    "notes": [],
    "anchor": "7-獨立小視窗headless-測不到視窗行為"
  },
  {
    "id": "8",
    "title": "回放",
    "total": 12,
    "auto": 8,
    "manual": [
      {
        "n": null,
        "t": "速度 1×／2×／4×、略過閒置都可以切換。"
      },
      {
        "n": null,
        "t": "回放頁「下載」選單的「錄製檔（JSON）」與「刪除」可用；刪除有確認。"
      },
      {
        "n": null,
        "t": "輸出影片的真實操作：按「開始輸出」後 Chrome 會詢問分享，選 StepTrace 分頁後開始、按取消則回到回放；輸出途中按 Chrome 的「停止共用」會顯示失敗原因；拿一段真實網站的錄製輸出，文字清楚、播放順暢。"
      },
      {
        "n": null,
        "t": "勾選多段輸出影片的真實操作：Chrome 只詢問一次分享；問要不要允許下載多個檔案時按允許，後面每段都有下載；用別的視窗蓋住 StepTrace 時仍繼續。"
      }
    ],
    "notes": [],
    "anchor": "8-回放"
  },
  {
    "id": "8b",
    "title": "回放方式：小視窗／網頁上（任務 17）",
    "total": 16,
    "auto": 9,
    "manual": [
      {
        "n": "1",
        "t": "真的 side panel 與工具列小選單：切到「網頁上」後按回放（最近的錄製、計時點、小選單「回放目前錄到的內容」），播放器蓋在目前分頁。"
      },
      {
        "n": "2",
        "t": "從全部錄製小視窗（真的 popup 視窗）按回放：蓋在主瀏覽器視窗的目前分頁，主瀏覽器視窗被帶到最前面（macOS 的視窗焦點 headle…"
      },
      {
        "n": "3",
        "t": "實際網站：GitHub（CSP、SPA）、公司內部系統；網頁本身在全螢幕或開著 <dialog> 時覆蓋層仍在最上層；外接螢幕、瀏覽器縮放（…"
      },
      {
        "n": "4",
        "t": "很長的錄製（數十 MB，例如第 11 節的 60 MB 檔）在網頁上回放的讀取時間可以接受。"
      },
      {
        "n": "5",
        "t": "螢幕閱讀器（VoiceOver）：覆蓋層念成對話框，控制列、播放鈕、進度條、計時點清單念得出來。"
      },
      {
        "n": "6",
        "t": "播放速度：在真的網站上用 2×、4× 看一段有很多動作的錄製，畫面、游標、點擊漣漪、事件提示跟得上；VoiceOver 念得出「播放速度」群…"
      },
      {
        "n": "7",
        "t": "控制列收起與固定：真的網站上播放一段，滑鼠移開控制列約 2 秒後控制列滑下去收起，底部中間只剩海軍藍小標籤（▲、時間、小進度條、「控制列」）…"
      }
    ],
    "notes": [],
    "anchor": "8b-回放方式小視窗網頁上任務-17"
  },
  {
    "id": "9",
    "title": "管理全部錄製、匯出、匯入、刪除",
    "total": 15,
    "auto": 13,
    "manual": [
      {
        "n": null,
        "t": "頂部「回放方式：小視窗 | 網頁上」切換鈕和右側「匯入錄製檔」「全部匯出」兩個按鈕在同一水平線、垂直置中；視窗拉窄時也不錯位。"
      },
      {
        "n": null,
        "t": "檢視切換的鍵盤與螢幕閱讀器：Tab 到「檢視」切換鈕，左右方向鍵在「依日期」「依欄位」之間切換；依欄位時 Tab 到表頭按 Enter 會排序，VoiceOver 念得出欄名與目前的排序方向；視窗拉窄時切換鈕不錯位；重新整理後檢視方式與排序還在，關掉視窗再打開回到依日期。"
      }
    ],
    "notes": [],
    "anchor": "9-管理全部錄製匯出匯入刪除"
  },
  {
    "id": "9b",
    "title": "編輯錄製（情境名稱與角色，任務 18）",
    "total": 11,
    "auto": 7,
    "manual": [
      {
        "n": "1",
        "t": "對話框的文字與版面：標題「編輯錄製」、號碼牌、專案、開始時間、長度；角色欄標籤「開始錄製時的角色（選填）」與說明文字；「錄製中出現的角色」說…"
      },
      {
        "n": "2",
        "t": "鉛筆好不好找：全部錄製每一列的鉛筆平常隱藏，只在滑過那列或用 Tab 聚焦時出現，請確認找得到。"
      },
      {
        "n": "3",
        "t": "回放頁儲存後：停在原本的時間點、不自動播放，是否符合預期。"
      },
      {
        "n": "4",
        "t": "真實網站：用會透過橋接送角色的網頁（例如第 13 節的 TrendMile CRM，在 console 送 role／page）錄一段，開始…"
      }
    ],
    "notes": [],
    "anchor": "9b-編輯錄製情境名稱與角色任務-18"
  },
  {
    "id": "9c",
    "title": "依網域顯示錄製（任務 19）",
    "total": 17,
    "auto": 7,
    "manual": [
      {
        "n": "1",
        "t": "真的 side panel：在 A 網站錄一段，切到 B 網站的分頁 → side panel「最近的錄製」立刻變成「這個網域 0」與空狀態…"
      },
      {
        "n": "2",
        "t": "頁籤外觀：「這個網域 N | 全部 N」選中的海軍藍加底線、未選灰字；「全部」時每列小字最後的網域是藍色、太長時截斷；空狀態的文字與「看全部…"
      },
      {
        "n": "3",
        "t": "記住頁籤：選「全部」後關掉 side panel 再打開仍是「全部」；另一個視窗的 side panel 也跟著（同一份偏好）。"
      },
      {
        "n": "4",
        "t": "鍵盤：Tab 到頁籤，左右鍵（以及 Home、End）切換；只有選中的頁籤在 Tab 順序裡。"
      },
      {
        "n": "5",
        "t": "真的工具列小選單：底部「這個網域最近：<名稱> · <日期>」，沒有時「這個網域還沒有錄製」，右邊仍是全部的總容量；「管理全部錄製」右側「這…"
      },
      {
        "n": "6",
        "t": "打開全部錄製帶入網域：從 B 網站的小選單「管理全部錄製」打開 → 網域篩選是 B；小視窗開著時，從 A 網站的 side panel「管理…"
      },
      {
        "n": "7",
        "t": "膠囊「開啟 StepTrace」：停止錄製後膠囊的「開啟 StepTrace」打開全部錄製，網域篩選是那一頁的網域。"
      },
      {
        "n": "8",
        "t": "網域篩選的外觀：選了網域時觸發鈕海軍藍底字、右邊接 ✕；選單列出所有網域與段數（段數多的在前，未知網域最後、灰字）；結果列「顯示 N / 全…"
      },
      {
        "n": "9",
        "t": "功能欄位：一般網站的錄製沒有「功能」篩選；用 wireframe（或第 12 節的參考實作）錄一段送了 feature 的 → 篩選出現、只…"
      },
      {
        "n": "10",
        "t": "舊錄製：用任務 19 之前的版本錄過的錄製，更新後第一次打開清單就有網域（讀一次事件補上）；錄製很多時第一次打開會不會明顯變慢。"
      }
    ],
    "notes": [],
    "anchor": "9c-依網域顯示錄製任務-19"
  },
  {
    "id": "9d",
    "title": "取消錄製（任務 20）",
    "total": 17,
    "auto": 7,
    "manual": [
      {
        "n": "1",
        "t": "真的 side panel：錄製中「停止並存檔／回放目前」下方是低調的灰字「取消錄製（不存檔）」，不會搶主要按鈕的注意力；按下後原地出現紅色…"
      },
      {
        "n": "2",
        "t": "真的工具列小選單（300px 寬）：「停止並存檔」下方同樣的文字按鈕與確認區，文字換行後仍好讀、不會撐出捲軸太多。"
      },
      {
        "n": "3",
        "t": "膠囊外觀：「錄製中 時間 ｜ 停止 收合 ｜ 垃圾桶 拖曳把手」，垃圾桶和停止之間有分隔線、看起來不像「關閉膠囊」；滑過或 Tab 到垃圾桶…"
      },
      {
        "n": "4",
        "t": "膠囊確認：按垃圾桶後膠囊原地變成「● 捨棄這段錄製？ 03:15 ［捨棄］［返回］」，焦點在「返回」（按 Enter 等於返回）；Esc 返…"
      },
      {
        "n": "5",
        "t": "膠囊捨棄：按「捨棄」→「已捨棄，這段沒有存檔」3 秒後消失，沒有「開啟 StepTrace」。收合成小圓點時沒有垃圾桶，要先展開。"
      },
      {
        "n": "6",
        "t": "螢幕閱讀器（VoiceOver）：垃圾桶唸「取消錄製（不存檔）」；確認時唸出「捨棄這段錄製？已錄 … 的內容不會存檔，也無法復原。」；捨棄後…"
      },
      {
        "n": "7",
        "t": "捨棄的結果：side panel 最近的錄製、全部錄製小視窗、容量都沒有這段；工具列圖示從金橘回到平常；chrome://extension…"
      },
      {
        "n": "8",
        "t": "同時開著確認：side panel 和膠囊都打開確認，從其中一處捨棄 → 另一處跟著回到待命（膠囊顯示「已捨棄」）；只按其中一處的「繼續錄製…"
      },
      {
        "n": "9",
        "t": "暫停中取消：按「回放目前」（小視窗或網頁上）讓錄製暫停，在 side panel 或小選單取消 → 關掉回放後不會再開始錄，膠囊不會再出現。"
      },
      {
        "n": "10",
        "t": "真實休眠：錄製中不動網頁超過 1 分鐘（service worker 自己休眠），再從膠囊取消 → 沒有殘留、圖示回到平常。"
      }
    ],
    "notes": [],
    "anchor": "9d-取消錄製任務-20"
  },
  {
    "id": "9e",
    "title": "暫停錄製（任務 21）",
    "total": 19,
    "auto": 8,
    "manual": [
      {
        "n": "1",
        "t": "真的 side panel：「停止並存檔」右邊是小的「暫停」，「回放目前」在下一列，「取消錄製（不存檔）」在最下面。按「暫停」→ 計時板變灰…"
      },
      {
        "n": "2",
        "t": "真的工具列小選單：「停止並存檔」右邊同樣的「暫停／繼續」，300px 寬放得下。"
      },
      {
        "n": "3",
        "t": "膠囊：「錄製中 時間 ｜ 暫停 停止 收合 ｜ 垃圾桶 把手」；按暫停 → 灰色「已暫停」、暫停鈕變成淺藍底的播放圖示（提示「繼續錄製」）；…"
      },
      {
        "n": "4",
        "t": "工具列圖示：暫停時換回白色游標（提示「StepTrace：錄製已暫停」），繼續後換回金橘。"
      },
      {
        "n": "5",
        "t": "暫停中不錄：暫停後在網頁打字、點擊、換頁、開新分頁操作，繼續後再操作一下、停止 → 回放沒有暫停期間的操作；繼續後的畫面是當下的畫面（換過頁…"
      },
      {
        "n": "6",
        "t": "長度與回放：錄 1 分鐘、暫停 1 分鐘、再錄 30 秒 → 清單和回放頁的長度都是約 1:30；回放播到暫停處直接接下去，沒有空白、沒有快…"
      },
      {
        "n": "7",
        "t": "手動暫停＋回放：手動暫停後按「回放目前」，關掉回放（小視窗或網頁上）→ 仍是暫停，不會自動繼續。沒有手動暫停時，關掉回放就繼續錄（和以前一樣…"
      },
      {
        "n": "8",
        "t": "回放造成的暫停中按「暫停」：回放目前錄製時 side panel 按鈕顯示「暫停」，按下後變「繼續」，關掉回放仍維持暫停。"
      },
      {
        "n": "9",
        "t": "暫停中可用：停止並存檔、回放目前、取消錄製都可以用；暫停中停止，長度算到暫停為止。"
      },
      {
        "n": "10",
        "t": "真實休眠：手動暫停後不動超過 1 分鐘（service worker 休眠），再按繼續 → 正常接著錄，時間沒有把休眠的時間算進去。"
      },
      {
        "n": "11",
        "t": "參考實作：下載這段的 JSON 匯入參考實作（第 12 節），可以回放；參考實作回放時會看到暫停那段空白（錄製檔保留真實時間戳，這是預期的）…"
      }
    ],
    "notes": [],
    "anchor": "9e-暫停錄製任務-21"
  },
  {
    "id": "10",
    "title": "service worker 休眠與分頁關閉",
    "total": 4,
    "auto": 2,
    "manual": [
      {
        "n": null,
        "t": "錄製中不動網頁超過 1 分鐘（讓 service worker 自己休眠），再操作一下、停止 → 回放休眠後的操作有錄到，沒有多一次「重新載…"
      },
      {
        "n": null,
        "t": "錄製中把整個 Chrome 關掉再打開：不會出現卡住的「錄製中」狀態（那段沒存檔的錄製會遺失，這是已知限制）。"
      }
    ],
    "notes": [],
    "anchor": "10-service-worker-休眠與分頁關閉"
  },
  {
    "id": "11",
    "title": "容量提醒",
    "total": 1,
    "auto": 1,
    "manual": [],
    "notes": [],
    "anchor": "11-容量提醒"
  },
  {
    "id": "12",
    "title": "和參考實作（wireframe 的 Tweaks 錄製工具）互通",
    "total": 1,
    "auto": 0,
    "manual": [
      {
        "n": null,
        "t": "（選做）在 wireframe 專案 npm run dev，從 Tweaks 下載一段，拖進 StepTrace 的匯入區回放；反過來把 …"
      }
    ],
    "notes": [],
    "anchor": "12-和參考實作wireframe-的-tweaks-錄製工具互通"
  },
  {
    "id": "13",
    "title": "實錄：TrendMile CRM",
    "total": 7,
    "auto": 0,
    "manual": [
      {
        "n": "1",
        "t": "啟動前端假資料模式（不用資料庫）："
      },
      {
        "n": "2",
        "t": "小選單輸入名稱（例如「業務新增客戶後建立商機」），專案顯示 localhost:5173；到 side panel 把專案改成「TrendM…"
      },
      {
        "n": "3",
        "t": "實際操作：登入（選 admin）、切幾個頁面、開一個對話框、在表單打字、送出、遇到一次欄位錯誤、重新整理一次。"
      },
      {
        "n": "4",
        "t": "橋接事件：TrendMile CRM 目前沒有送事件的程式。可以先在網頁的 DevTools console 手動送，確認會出現在計時點與回…"
      },
      {
        "n": "5",
        "t": "停止 → 回放：畫面正常、輸入是 *、提示與計時點正確、沒有膠囊。"
      },
      {
        "n": "6",
        "t": "下載 JSON，用參考實作的時間軸腳本看 AI 會讀到什麼："
      },
      {
        "n": "7",
        "t": "錄製中操作時網頁沒有明顯延遲（捲動、打字、開對話框）。"
      }
    ],
    "notes": [],
    "anchor": "13-實錄trendmile-crm"
  },
  {
    "id": "14",
    "title": "效能",
    "total": 1,
    "auto": 0,
    "manual": [
      {
        "n": null,
        "t": "在自己常用的網站錄 10 分鐘以上的實際操作：網頁沒有卡頓；停止很快；回放可以載入。"
      }
    ],
    "notes": [],
    "anchor": "14-效能"
  },
  {
    "id": "15",
    "title": "交給同事安裝",
    "total": 3,
    "auto": 0,
    "manual": [
      {
        "n": null,
        "t": "npm run build 後把 .output/chrome-mv3/ 整個資料夾壓縮給同事（或 npm run zip，產生 .outp…"
      },
      {
        "n": null,
        "t": "同事照第 0 節「載入未封裝項目」安裝，能開始錄製、回放、下載。"
      },
      {
        "n": null,
        "t": "提醒同事：更新版本時在 chrome://extensions 按重新載入（錄製清單保留在擴充功能自己的 IndexedDB，移除擴充功能會…"
      }
    ],
    "notes": [],
    "anchor": "15-交給同事安裝"
  }
];

const POINTS: { text: string; secs: string[] }[] = [
  { text: "真的工具列小選單：高度不出現捲軸、角色下拉選單、「?」提示、Esc", secs: ["1"] },
  { text: "真的 side panel：目前分頁資訊列、回放方式切換鈕", secs: ["1", "6"] },
  { text: "「網頁上」回放：真的 side panel／小選單／全部錄製視窗、真實網站、縮放比例、大檔", secs: ["8b"] },
  { text: "獨立小視窗的位置大小記憶、單一視窗、多螢幕", secs: ["7"] },
  { text: "捲軸外觀（macOS「捲軸：自動」、拖曳中的顏色）", secs: ["1"] },
  { text: "自己網站與 TrendMile CRM 的實錄", secs: ["13"] },
  { text: "service worker 自己休眠後接續", secs: ["10"] },
  { text: "螢幕閱讀器（VoiceOver）：角色下拉選單、開始按鈕、網頁上回放的控制列", secs: ["1", "8b"] },
  { text: "編輯錄製：對話框文字與版面、鉛筆好不好找、回放頁儲存後的行為、真實網站網頁送的角色沒被改", secs: ["9b"] },
];

const C = {
  navy: "#1b4f9c",
  blue: "#2c6ebb",
  blue50: "#eef4fb",
  blue100: "#d6e4f5",
  orange: "#ed9b26",
  orange50: "#fdf4e6",
  orange700: "#a04f15",
  ink: "#262e3d",
  text: "#3a4456",
  muted: "#6c798e",
  faint: "#9aa6b8",
  line: "#e1e6ee",
  white: "#ffffff",
};

const findSec = (id: string) => SECTIONS.find((s) => s.id === id);

export default function AcceptManualWalkthrough() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [seen, setSeen] = useState<boolean[]>(() => POINTS.map(() => false));
  const point = POINTS[step];
  const seenCount = seen.filter(Boolean).length;

  const toggleSeen = () => setSeen((prev) => prev.map((v, i) => (i === step ? !v : v)));

  const navBtn = (disabled: boolean) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "6px 12px",
    fontSize: 13,
    borderRadius: 6,
    border: `1px solid ${C.line}`,
    background: C.white,
    color: disabled ? C.faint : C.text,
    cursor: disabled ? "default" : "pointer",
  });

  return (
    <div style={{ width: "100%", color: C.text, fontSize: 14 }} className="not-prose">
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <span style={{ fontSize: 13, color: C.muted, whiteSpace: "nowrap" }}>
          看過 <strong style={{ color: C.orange700 }}>{seenCount}</strong> / {POINTS.length} 點
        </span>
        <div style={{ flex: 1, height: 6, borderRadius: 3, background: C.line, overflow: "hidden" }} aria-hidden="true">
          <motion.div
            animate={{ width: `${(seenCount / POINTS.length) * 100}%` }}
            transition={{ duration: reduce ? 0 : 0.3, ease: "easeOut" }}
            style={{ height: "100%", background: C.orange }}
          />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "44px minmax(0, 1fr)", gap: 16 }}>
        <div role="group" aria-label="選擇重點" style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          <div aria-hidden="true" style={{ position: "absolute", top: 14, bottom: 14, left: "50%", width: 1, background: C.line }} />
          {POINTS.map((_, i) => {
            const active = i === step;
            const done = seen[i];
            return (
              <button
                key={i}
                type="button"
                aria-label={`第 ${i + 1} 點${done ? "（看過了）" : ""}`}
                aria-current={active ? "step" : undefined}
                onClick={() => setStep(i)}
                style={{
                  position: "relative",
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  border: `1px solid ${active ? C.navy : done ? C.orange : C.line}`,
                  background: active ? C.navy : done ? C.orange50 : C.white,
                  color: active ? C.white : done ? C.orange700 : C.muted,
                  fontSize: 12,
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                {done && !active ? <Check size={14} /> : i + 1}
              </button>
            );
          })}
        </div>

        <div style={{ minHeight: 360, display: "flex", flexDirection: "column" }}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={step}
              initial={reduce ? false : { opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 1 } : { opacity: 0, x: -10 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              aria-live="polite"
              style={{ flex: 1 }}
            >
              <div style={{ fontSize: 12, color: C.muted }}>重點 {step + 1}</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: C.ink, margin: "2px 0 12px", lineHeight: 1.5 }}>{point.text}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {point.secs.map((id) => {
                  const s = findSec(id);
                  if (!s) return null;
                  const m = s.total - s.auto;
                  return (
                    <div key={id} style={{ border: `1px solid ${C.line}`, borderRadius: 8, padding: "10px 12px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                        <a href={`#${s.anchor}`} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "2px 10px", borderRadius: 12, background: C.blue50, color: C.navy, fontSize: 13, textDecoration: "none" }}>
                          <ArrowDownToLine size={13} /> 第 {s.id} 節 {s.title}
                        </a>
                        <span style={{ fontSize: 12, color: C.muted }}>
                          要手動 {m}
                          {s.notes.length ? ` · 手動看 ${s.notes.length}` : ""} · 已自動驗證 {s.auto}
                        </span>
                      </div>
                      {m === 0 && s.notes.length === 0 ? (
                        <div style={{ fontSize: 13, color: C.muted }}>這一節的項目都已自動驗證；重點在真的 side panel 上用眼睛看一次。</div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 5, maxHeight: 200, overflowY: "auto", paddingRight: 4 }}>
                          {s.manual.map((it, i) => (
                            <div key={`m${i}`} style={{ display: "flex", gap: 8, fontSize: 13, lineHeight: 1.55 }}>
                              <span style={{ flex: "none", minWidth: 22, height: 20, borderRadius: 4, background: C.orange50, color: C.orange700, fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 4px" }}>{it.n ?? "·"}</span>
                              <span>{it.t}</span>
                            </div>
                          ))}
                          {s.notes.map((it, i) => (
                            <div key={`n${i}`} style={{ display: "flex", gap: 8, fontSize: 13, lineHeight: 1.55 }}>
                              <span style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: 3, height: 20, borderRadius: 4, border: `1px solid ${C.orange}`, color: C.orange700, fontSize: 11, padding: "0 5px" }}>
                                <Flag size={10} />手動看
                              </span>
                              <span>{it.t}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          </AnimatePresence>

          <div role="group" aria-label="走查操作" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <button type="button" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))} style={navBtn(step === 0)}>
              <ChevronLeft size={14} /> 上一點
            </button>
            <button type="button" disabled={step === POINTS.length - 1} onClick={() => setStep((s) => Math.min(POINTS.length - 1, s + 1))} style={navBtn(step === POINTS.length - 1)}>
              下一點 <ChevronRight size={14} />
            </button>
            <button
              type="button"
              aria-pressed={seen[step]}
              onClick={toggleSeen}
              style={{
                marginLeft: "auto",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 14px",
                fontSize: 13,
                borderRadius: 6,
                border: `1px solid ${seen[step] ? C.orange : C.navy}`,
                background: seen[step] ? C.orange50 : C.navy,
                color: seen[step] ? C.orange700 : C.white,
                cursor: "pointer",
              }}
            >
              <Check size={14} /> {seen[step] ? "看過了" : "標成看過"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
