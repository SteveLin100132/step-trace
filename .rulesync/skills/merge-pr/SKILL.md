---
name: merge-pr
description: "合併 GitHub Pull Request:先確認審查、CI 與衝突狀態都通過,在內容定案後把 changelog 條目寫進 CHANGELOG.md 的 Unreleased 區段,用 gh CLI 以 merge commit 合併後清理分支並同步本地。使用者明確要求「合併 PR」「merge PR」「把這個 PR 合進去」「merge 進 develop/main」時使用。"
targets: ["*"]
compatibility: "需要 git 與已登入的 GitHub CLI (gh)"
claudecode:
  argument-hint: "[pr-number|url]"
codexcli:
  short-description: 檢查、寫入 changelog 後合併 GitHub Pull Request
---

# 合併 Pull Request

合併會改動共用分支,而且不容易復原。所以這個 skill 的重點在合併**之前**:
把所有條件查清楚,任何一項不成立就停下來回報,而不是想辦法讓合併成功。

只有在使用者明確要求合併時才執行。「PR 開好了」「CI 過了」「看起來可以了」
都不算合併的指示。

## 1. 確定要合併哪個 PR

- 使用者給了編號或網址,就用那個。
- 沒給的話,用目前分支對應的 PR。
- 兩者都沒有,或目前分支對到不只一個開啟中的 PR,就問使用者,不要猜。

以下用 `<pr>` 代表 PR 編號,`<base>` 代表目標分支(`baseRefName`)。

## 2. 收集狀態

```bash
gh pr view <pr> --json number,title,url,state,isDraft,author,baseRefName,headRefName,headRefOid,isCrossRepository,maintainerCanModify,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,autoMergeRequest
gh pr checks <pr>
gh api "repos/{owner}/{repo}/compare/<base>...<headRefOid>" -q .behind_by
```

`gh pr checks` 在有檢查失敗或進行中時會回傳非零結束碼,這是正常行為,
以它印出的內容為準,不要當成指令出錯。

第三個指令回傳 PR 分支落後目標分支幾個提交,0 代表已是最新。
`{owner}/{repo}` 照寫即可,`gh` 會自動代換成目前的 repo。

## 3. 合併前檢查

逐項確認。**任何一項不成立就停止**,告訴使用者是哪一項、目前的狀態是什麼:

| 檢查 | 必須是 | 不成立時 |
|---|---|---|
| `state` | `OPEN` | 已合併或已關閉,回報後結束 |
| `isDraft` | `false` | 草稿不能合併;問使用者是否要轉為 ready |
| `mergeable` | `MERGEABLE` | `CONFLICTING` 代表有衝突,見下方;`UNKNOWN` 稍等幾秒後重查一次 |
| `mergeStateStatus` | 不是 `BEHIND`、`BLOCKED` | `BEHIND` 見下方「分支落後時」;`BLOCKED` 代表分支保護規則有條件未滿足,回報後停止 |
| CI 檢查 | 全部通過,或這個 PR 沒有任何檢查 | 列出失敗或進行中的項目,見下方 |
| `reviewDecision` | `APPROVED` 或空值 | `CHANGES_REQUESTED`、`REVIEW_REQUIRED` 都不能合併 |

`reviewDecision` 為空值代表這個 repo 沒有要求審查。這種情況可以合併,
但要在回報中註明「此 PR 未經審查」。

這裡的 CI 指的是**合併前**針對 PR 分支執行的檢查(PR 頁面上的 checks),
不是合併後在目標分支上觸發的建置或部署。`gh pr checks` 回報沒有任何檢查時,
代表這個 repo 沒有設定 PR 檢查:這一項視為通過,並在回報中註明「此 PR 沒有 CI 檢查」。

**有衝突時**:回報衝突的檔案,不要自行解衝突後直接合併。
解衝突等於改動 PR 內容,需要使用者同意,而且解完之後 CI 與審查要重新來過。

**CI 還在跑時**:回報哪些檢查尚未完成,問使用者要等待還是改天再合併。
使用者要等的話用 `gh pr checks <pr> --watch`,跑完後重新執行第 2、3 步。

**CI 失敗時**:回報失敗的檢查名稱與連結後停止。不要為了通過而重跑到綠燈、
跳過檢查或修改 CI 設定。

**分支落後時**(目標分支比 PR 分支新):目標分支在活躍的 repo 裡幾乎永遠比較新,
所以落後本身不是停止的理由。要怎麼處理,取決於這個 PR 會不會執行第 4 步;
repo 沒有 `CHANGELOG.md` 而需要先問使用者時,先問完再判斷。

- **這個 PR 會執行第 4 步(寫入 changelog)**:第 4 步本來就會把目標分支併進來,
  落後的問題在那裡一併解決,這裡不用另外處理,`BEHIND` 也不算檢查失敗。
- **這個 PR 會跳過第 4 步**:
  - `mergeStateStatus` 不是 `BEHIND`:照常合併,在合併摘要與最後的回報中註明
    「合併時分支落後 `<base>` N 個提交」,讓使用者知道 CI 是在較舊的基礎上通過的。
  - `mergeStateStatus` 是 `BEHIND`:代表分支保護要求分支必須是最新。
    停下來回報落後幾個提交,使用者同意後執行 `gh pr update-branch <pr>`,
    等 CI 跑完再從第 2 步重新檢查。

## 4. 寫入 changelog

前三步都通過,代表 PR 的內容已經定案,這時才寫 changelog 條目,只需要寫一次。
條目要在合併**之前**提交到 PR 分支上,跟著 PR 一起進目標分支;
不要等合併後再直接推送到目標分支。

### 什麼時候跳過

符合任一項就跳過這一步,直接到第 5 步,並在最後的回報中說明跳過的原因:

- 這個 PR 屬於發版流程:`release/*`、`hotfix/*` 合併到主線的 PR,
  或 `release/*`、主線合併回 `develop` 的回併 PR。版本區段由 release skill 處理。
- 這個 PR 沒有使用者感受得到的變更(純 CI 設定、測試、不改變行為的重構、錯字)。
  拿不定主意時就寫。
- `Unreleased` 區段已經有這個 PR 的條目(找得到 `(#<pr>)`),而且內容與最終的 diff 相符。
  條目存在但已經過時的話,照下面的流程修正它,不要再新增一條。
- repo 根目錄沒有 `CHANGELOG.md`,而且使用者不要建立,見下方。

### repo 沒有 CHANGELOG.md 時

上面前兩項已經成立的話,這個 PR 本來就不用寫,直接跳過,不必問。
否則依序判斷:

1. **專案自己的規則檔已經寫明不使用 changelog**(例如 `AGENTS.md`、`CLAUDE.md`):
   跳過,不要問。
2. **其他情況,問使用者要不要建立 `CHANGELOG.md` 並從這個 PR 開始記錄**,
   問完才繼續。不要沒問就建立,也不要沒問就跳過。
   - 使用者要建立:照下面的流程進行,在寫入條目的同一個提交裡建立檔案。
   - 使用者不要:跳過這一步。並告訴使用者,這個專案確定不用 changelog 的話,
     可以在專案的規則檔寫明,之後就不會再問。
3. **無法詢問使用者時**(例如非互動執行):跳過,並在回報中註明。

新檔案用下面的內容,語言跟隨這個 repo 既有的文件;條目照「條目怎麼寫」加在 `Unreleased` 底下:

```markdown
# Changelog

本專案所有值得注意的變更都記錄在這個檔案。

格式依循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/),
版本號依循[語意化版本](https://semver.org/lang/zh-TW/)。

## [Unreleased]
```

### 開始前

這一步會在 PR 分支上新增提交,所以先告訴使用者一行:
接下來會把 `<base>` 併入分支(落後時)、新增 changelog 提交,
PR 上有檢查的話還會等 CI 重跑。
這是使用 changelog 的 repo 的固定流程,說明後直接進行,不必等使用者回覆。

以下情況先停下來回報:

- 本地有未提交的變更(`git status --short` 不是空的)。
- PR 來自 fork(`isCrossRepository` 為 `true`)而且 `maintainerCanModify` 為 `false`,
  無法推送到 PR 分支。問使用者要請作者補上條目,還是這次不寫。

### 流程

```bash
gh pr checkout <pr>
git fetch origin <base>
git merge --no-ff origin/<base>     # 只有落後(behind_by 大於 0)時才需要
```

先併入目標分支再寫,是因為 `Unreleased` 是所有 PR 都在同一個位置加行的地方,
不先同步的話幾乎一定衝突。`git merge` 出現衝突時執行 `git merge --abort`,
依第 3 步「有衝突時」處理,不要自行解衝突。

接著讀完整的最終變更,據此撰寫條目:

```bash
git diff origin/<base>...HEAD
```

### 條目怎麼寫

- 寫在 `## [Unreleased]` 區段對應的分類底下。分類不存在就新增;
  整個 `Unreleased` 區段不存在時,加在檔案最上方的版本區段之前。
- 格式、語言、分類名稱都跟隨檔案裡既有的條目。檔案看不出慣例時,
  用 [Keep a Changelog](https://keepachangelog.com/) 的分類,條目格式為
  `- <描述> (#<pr>)`。
- 寫給這個專案的使用者看:描述他們會感受到的改變,不是實作細節。
  「新增匯出 CSV 的功能」而不是「加入 CsvExporter 類別」。
- 一個 PR 通常一條。包含多個彼此獨立的變更時才分成多條,每條都帶 `(#<pr>)`。
- 只動 `Unreleased` 區段,不要修改已發布版本的內容。

分類對照:

| 變更性質 | 分類 |
|---|---|
| 新功能(`feat`) | Added |
| 既有功能的行為改變、效能改善(`refactor`、`perf` 中使用者感受得到的) | Changed |
| 錯誤修正(`fix`) | Fixed |
| 移除功能 | Removed |
| 預告將移除 | Deprecated |
| 安全性修正 | Security |

破壞性變更在條目開頭標明,例如 `- **破壞性變更**:<描述> (#<pr>)`。

### 提交、推送、重新檢查

```bash
git add CHANGELOG.md
git commit -m "docs: 更新 CHANGELOG (#<pr>)"
git push
```

提交訊息沿用 repo 的提交慣例。推送被拒絕時回報原因後停止,不要 force push。

推送後 PR 的最新提交已經改變,先前的檢查結果全部作廢:

```bash
gh pr checks <pr> --watch
```

要不要等,看推送前第 2 步的結果:

- **推送前 PR 上有檢查**:剛推送完的幾秒內 CI 可能還沒開始,
  若列出的檢查是空的或仍是舊的,稍等再查,直到新提交的檢查跑完。
- **推送前 PR 上就沒有任何檢查**:這個 repo 沒有設定 PR 檢查,
  沒有東西可等,略過上面的指令,不要空等。

接著**從第 2 步重新收集狀態、重做第 3 步的所有檢查**,
之後的步驟一律使用新的 `headRefOid`。

重新檢查時若 `reviewDecision` 不再是 `APPROVED`,代表這個 repo 會在新推送後撤銷審查。
停下來告訴使用者需要重新審查;審查通過後再次執行這個 skill 時,
條目已經存在,會直接跳過這一步進入合併。

## 5. 確認合併方式

**一律用 merge commit**,不論目標分支是 `develop` 還是主線。

合併要在歷史上留下明確的紀錄。merge commit 有兩個父提交,看得出哪些提交屬於同一次合併,
也能用一次 revert 還原整個合併。squash 把分支壓成單一提交,rebase and merge 把提交
直接接到目標分支後面,兩者都不會產生合併提交,歷史看起來和快進(fast-forward)一樣,
所以都不使用。合併進主線時,squash 與 rebase 還會讓主線與 `develop` 的歷史分岔,
造成回併與下一次發版出現假衝突。

合併前確認 repo 允許 merge commit:

```bash
gh repo view --json mergeCommitAllowed -q .mergeCommitAllowed
```

- 回傳 `false`:停下來回報,請使用者到 repo 設定開啟,不要自己改用 squash 或 rebase。
- 使用者指定 squash 或 rebase:說明這條規範並請他確認,確認後才照做。
  目標分支是主線時不接受這個例外。

## 6. 合併

合併前先向使用者回報一行摘要:PR 標題、來源分支 → 目標分支、
是否刪除分支、寫入的 changelog 條目。使用者這次的要求如果已經明確涵蓋這個 PR,
回報後直接合併;有任何出乎預期的地方(目標分支不是預期的、變更量特別大)先問。

repo 沒有審查要求(`reviewDecision` 為空值)時,PR 未經審查是常態,不算出乎預期:
在這行摘要與最後的回報中註明「此 PR 未經審查」即可,不必為此先問使用者。

合併提交的標題用 PR 標題加上編號,內文用 PR 說明的摘要段落。
這樣用 `git log --first-parent` 看目標分支時,就是一個 PR 一行:

```bash
gh pr merge <pr> --merge --delete-branch \
  --match-head-commit <headRefOid> \
  --subject "<PR 標題> (#<pr>)" \
  --body "<PR 摘要>"
```

- `--match-head-commit` 一律帶上最近一次第 2 步取得的 `headRefOid`,
  確保合併進去的就是檢查過的那個提交,檢查之後若有人再推送就會被擋下。
- `--delete-branch` 只用在合併後就不再需要的分支:功能分支,以及合併回 `develop` 的 `release/*`。
  以下兩種來源分支**不要**加:`develop`、`main`、`master` 這類長期分支;
  合併進主線的 `release/*`,它之後還要合併回 `develop`。
- 使用者要求「CI 過了自動合併」時才用 `--auto`,其他情況不要用。

## 7. 同步本地

合併成功後,把本地帶回目標分支的最新狀態:

```bash
git switch <base>
git pull --ff-only
git fetch --prune
```

- 切換前先看 `git status`。本地有未提交的變更就不要切換,回報後交給使用者處理。
- 這次合併有刪除遠端分支、而本地的同名分支還在時,用 `git branch -d` 一併刪除。
  `-d` 拒絕刪除時不要改用 `-D`,回報原因即可。

## 8. 回報

回覆使用者:

- PR 連結與標題
- 目標分支、合併提交的 SHA
- 寫入的 changelog 條目;跳過的話說明原因;這次新建了 `CHANGELOG.md` 的話也要講
- 遠端與本地分支是否已刪除
- 目前本地所在的分支
- 需要注意的事項(例如此 PR 未經審查、此 PR 沒有 CI 檢查、
  合併時分支落後目標分支 N 個提交)

## 不要做的事

- 不要使用 `--admin` 繞過分支保護規則。
- 不要在 CI 失敗、進行中,或審查未通過時合併。
- 不要自行解衝突後直接合併。
- 不要用快進(fast-forward)、squash 或 rebase 的方式合併;本地合併一律加 `--no-ff`。
- 不要 approve 自己正在合併的 PR,也不要請別的帳號或工具代為 approve。
- 不要為了讓合併成功而 force push、關閉必要檢查或修改分支保護設定。
- 不要在合併後把 changelog 直接推送到目標分支,也不要修改已發布版本的區段。
- 不要刪除長期分支(`main`、`master`、`develop`)。
- 不要一次合併多個 PR,除非使用者逐一列出;每個 PR 都要各自跑完整套檢查。
