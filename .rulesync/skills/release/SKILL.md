---
name: release
description: "發布新版本:依 git-flow 從 develop 切出 release 分支發版到 main。決定版本號、將 CHANGELOG.md 的 Unreleased 定稿為版本區段、開發版 PR 並合併、打 tag、建立 GitHub Release,再把 release 分支合併回 develop。使用者明確要求「發版」「發布新版本」「release」「把 develop 發到 main」「出一版」時使用。"
targets: ["*"]
compatibility: "需要 git 與已登入的 GitHub CLI (gh)"
claudecode:
  argument-hint: "[version]"
codexcli:
  short-description: 從 develop 切 release 分支發版到 main 並建立 GitHub Release
---

# 發布新版本

依 git-flow 把 `develop` 上累積的變更發布到主線:從 `develop` 切出 release 分支、
定稿版本號與 changelog、合併進主線、打 tag、建立 GitHub Release,最後把 release 分支
合併回 `develop`。

發版是公開且難以收回的動作,tag 與 Release 一旦推出去,別人可能已經拿去用了。
所以這個 skill 有兩個**一定要等使用者確認**的地方:版本號(第 3 步)與打 tag(第 6 步)。
其餘步驟檢查通過就直接進行,檢查不過就停下回報。

只有在使用者明確要求發版時才執行。

以下用 `<main>` 代表主線分支(repo 的預設分支,通常是 `main` 或 `master`),
`X.Y.Z` 代表這次的版本號,`vX.Y.Z` 代表對應的 tag。

repo 沒有 `develop` 分支時不適用,回報後結束。從主線緊急修正(hotfix)也不在範圍內。

發版會開兩個 PR,以下分別稱為:

- **發版 PR**:`release/vX.Y.Z` → `<main>`,這一版正式進入主線。
- **回併 PR**:`release/vX.Y.Z` → `develop`,把版本定稿帶回 `develop`。

## 1. 判斷進度

發版常常會卡在等審查而中斷,所以每次執行都先判斷目前進行到哪裡,從那裡接續。
不要重開已經存在的 PR,也不要重複打 tag。

```bash
git fetch origin --tags --prune
git tag --list --sort=-v:refname | head -5
git branch -r --list 'origin/release/*'
gh pr list --state open --json number,title,url,headRefName,baseRefName
gh pr list --state merged --base <main> --limit 10 --json number,title,url,headRefName,mergeCommit,mergedAt -q '[.[] | select(.headRefName | startswith("release/"))][0]'
```

最後一個指令回傳最近一次合併進 `<main>` 的 release 分支 PR,沒有的話沒有輸出。

只有找到**這套流程自己留下的痕跡**,才算有進行中的發版。由上往下比對,取第一個成立的:

| 證據 | 從哪裡接續 |
|---|---|
| 有開啟中的 `release/vX.Y.Z` → `<main>` PR,標題是 `release: vX.Y.Z` | 第 5 步 |
| 遠端有 `release/vX.Y.Z` 分支,tag `vX.Y.Z` 不存在,上面兩個 `gh pr list` 也都查不到它的 PR | 第 3 步,版本號用分支名稱裡的那個 |
| 最近一次合併的 `release/vX.Y.Z` → `<main>` PR 標題是 `release: vX.Y.Z`,而 tag `vX.Y.Z` 不存在 | 第 6 步 |
| 同上,tag `vX.Y.Z` 已存在,但 `gh release view vX.Y.Z` 查不到 Release | 第 6 步,只補建 Release |
| 同上,tag 與 Release 都在,但遠端還有 `release/vX.Y.Z` 分支 | 第 7 步 |
| 以上皆非 | 全新的發版,從第 2 步開始 |

判斷時注意:

- **不要替舊版本補做任何事**。這個 repo 以前若不是用這套流程發版,可能會有沒建過
  GitHub Release 的舊 tag,或 changelog 裡有沒打過 tag 的版本。這些都不是進行中的發版,
  上表刻意只認 `release/vX.Y.Z` 分支與 `release: vX.Y.Z` 標題,就是為了不把它們算進來。
- **證據不完整或互相矛盾時不要猜**。例如有開啟中的 PR 要合併進 `<main>`,
  但來源分支或標題不是發版格式,或同時有兩個 `release/*` 分支。
  列出看到的狀況,問使用者要怎麼處理。
- 接續到第 6 步時,合併提交的 SHA 取自上面最後一個指令回傳的 `mergeCommit.oid`,
  版本號取自那個 PR 的標題。

接續進行中的發版時,先告訴使用者一行「接續 vX.Y.Z 的發版,目前在第 N 步」。

## 2. 發版前檢查

逐項確認,任何一項不成立就停止並回報:

```bash
git status --short
git rev-list --count --no-merges origin/<main>..origin/develop
git log --no-merges --oneline origin/develop..origin/<main>
```

| 檢查 | 必須是 | 不成立時 |
|---|---|---|
| 本地工作目錄 | 沒有未提交的變更 | 列出檔案,交給使用者處理 |
| `develop` 上 `<main>` 沒有的非合併提交數 | 大於 0 | 沒有東西可發,回報後結束 |
| `<main>` 上 `develop` 沒有的非合併提交 | 沒有 | 見下方「主線有 develop 沒有的內容」 |
| `CHANGELOG.md` 的 `Unreleased` 區段 | 有條目 | 見下方「Unreleased 是空的」 |

兩邊都只看非合併提交:發版 PR 與回併 PR 各會留下一個不含變更的合併提交,不算差異。

**主線有 develop 沒有的內容**:代表有人直接改了主線(例如 hotfix)、
上一次發版沒有合併回 `develop`,或上一次發版被 squash 合併了。
這時直接發版會產生衝突,或把主線上的修正蓋掉。停下來列出那些提交,
告訴使用者要先開一個 `<main>` → `develop` 的 PR 把它們合併回來(用 merge commit),
完成後再重新發版。不要自行處理。

**Unreleased 是空的**:`develop` 有新的提交,但沒有任何 changelog 條目,
代表這段期間的變更都被判定為使用者無感。問使用者是否仍要發版;
要的話,版本區段寫一行說明(例如「內部維護,無使用者可見的變更」)。

**repo 沒有 `CHANGELOG.md`**:不要自行建立。第 4 步只更新版本檔,
版本號改從上次 tag 以來的提交訊息判斷,Release 說明改用 GitHub 自動產生的內容。
在回報中註明這次發版沒有更新 changelog。

## 3. 決定版本號

使用者已經指定版本號就用它,仍然執行下面的檢查;沒指定就依規則建議一個。

目前版本取自最新的版本 tag。tag 的格式(有沒有 `v` 前綴)跟隨既有的 tag,
沒有任何 tag 時用 `vX.Y.Z`。

依語意化版本(SemVer),看 `Unreleased` 的內容決定升哪一位:

| `Unreleased` 的內容 | 升級 | 例子 |
|---|---|---|
| 有破壞性變更,或有 Removed | major | 1.4.2 → 2.0.0 |
| 有 Added、Changed、Deprecated | minor | 1.4.2 → 1.5.0 |
| 只有 Fixed、Security | patch | 1.4.2 → 1.4.3 |

- 還沒有任何 tag:建議 `0.1.0`。
- 目前是 `0.x`:破壞性變更升 minor 即可(0.4.2 → 0.5.0),這是 SemVer 對初期開發的慣例。
  要不要升到 `1.0.0` 是產品決定,交給使用者。

檢查:新版本必須大於目前版本,而且 tag `vX.Y.Z` 還不存在。

接著找出專案裡記錄版本號的檔案(例如 `package.json`、`pyproject.toml`、`Cargo.toml`、
`pom.xml`、`VERSION`),它們要在第 4 步一起更新。

**向使用者確認後才繼續**,一次講清楚:

- 目前版本與建議的新版本,以及這樣升級的理由
- 這一版會包含的 changelog 條目
- 會一併更新的版本檔

### 同時詢問負責人

負責人只問一次,和版本號放在同一次詢問裡。發版 PR 與回併 PR 都用同一個答案,
不要每開一個 PR 就問一次。

先查這個 repo 實際可以指派的人,以及自己是誰:

```bash
gh api "repos/{owner}/{repo}/assignees" -q '.[].login'
gh api user -q .login
```

- 使用者已經指定負責人,或已經說不指派:照做,不用問。
- 把「指派給自己」排在最前面,並標明是建議。
- 選項放得下時,把其他可指派的人也列出來;放不下就把帳號寫在問題裡,
  讓使用者直接回答。
- 一定要提供「不指派」的選項,可以複選。
- 使用者回答的人不在可指派的名單裡,就告訴他這個帳號無法被指派,不要硬加。
- 無法詢問使用者時(例如非互動執行),不指派,並在回報中註明。

## 4. release 分支:定稿並開發版 PR

從 `develop` 切出 `release/vX.Y.Z`,版本定稿的提交放在這個分支上,再由它合併進主線。
這一版的內容就是切出當下的 `develop`:之後才合併進 `develop` 的 PR 不會被帶進這一版,
所以發版期間 `develop` 可以照常開發。

```bash
git switch -c release/vX.Y.Z origin/develop
```

**分支已經存在時**(第 1 步判斷出來的,或團隊先切出分支做發版前的修正):不要重新建立,
改用 `git switch release/vX.Y.Z` 與 `git pull --ff-only`。分支上的 `CHANGELOG.md`
最上方已經是 `X.Y.Z` 區段,代表已經定稿過,直接跳到下面的 `gh pr create`;
還沒有就從定稿做起。

### 修改 CHANGELOG.md

- 把 `## [Unreleased]` 底下的內容移到新的版本區段 `## [X.Y.Z] - YYYY-MM-DD`,
  日期用今天。標題格式跟隨檔案裡既有的版本區段。
- 在它上方留一個空的 `## [Unreleased]`。
- 刪掉沒有任何條目的分類標題。
- 檔案底部有版本比較連結的話一併更新:新增這一版的連結,
  `Unreleased` 的連結改成從 `vX.Y.Z` 比到 `HEAD`。
- 不要改動條目的文字,也不要動到更早的版本區段。

### 更新版本檔

把第 3 步找到的版本檔改成 `X.Y.Z`。連帶的 lock 檔用該生態系的工具更新
(例如 `npm install --package-lock-only`),不要手動編輯。

### 提交並開 PR

```bash
git add -A
git commit -m "chore(release): vX.Y.Z"
git push -u origin release/vX.Y.Z
awk -v v="X.Y.Z" 'index($0, "## [" v "]") == 1 {f=1; next} /^## \[/ {f=0} f' CHANGELOG.md > <暫存檔>
gh pr create --base <main> --head release/vX.Y.Z --title "release: vX.Y.Z" --body-file <暫存檔>
```

- `git add -A` 之前先確認變更只有 `CHANGELOG.md`、版本檔與 lock 檔。
- PR 說明直接用這一版的 changelog 區段,`awk` 那一行就是把它取出來。
  暫存檔放在系統的暫存目錄,不要放在 repo 裡。
- repo 沒有 `CHANGELOG.md` 時,PR 說明改為列出這一版包含的提交。
  沒有版本檔可改、分支上沒有新提交也沒關係,照樣推送分支並開 PR。

### 標籤與負責人

發版 PR 與第 7 步的回併 PR 用同一套標籤與負責人。

**標籤**是固定的,不必像一般 PR 那樣詢問使用者:

```bash
gh label list --limit 100 --json name -q '.[].name'
```

- repo 有名為 `release` 的標籤:建立 PR 時加上 `--label "release"`。
- 沒有:不加標籤,也不要為此建立標籤。

**負責人**用第 3 步問到的答案:每個帳號各用一個 `--assignee "<帳號>"` 帶上,
指派給自己時用 `--assignee "@me"`;使用者選擇不指派就不加。

## 5. 合併發版 PR

依 merge-pr skill 的流程檢查與合併,並遵守以下幾點:

- **只能用 merge commit**。不要 squash 或 rebase,否則主線與 `develop` 的歷史會分岔,
  回併與下一次發版就會出現假衝突。repo 不允許 merge commit 時停下來回報。
- **不要刪除 `release/vX.Y.Z`**。第 7 步還要用它合併回 `develop`,合併時不加 `--delete-branch`。
- 不寫 changelog(已在第 4 步定稿)。
- 合併前確認分支上的 `CHANGELOG.md` 已經定稿:`Unreleased` 是空的,緊接著就是 `X.Y.Z` 區段。
  用 `git show origin/release/vX.Y.Z:CHANGELOG.md` 查看。

審查要求修改時,修正提交在 `release/vX.Y.Z` 上,不要另外改 `develop`;
這些修正會在第 7 步跟著回到 `develop`。

需要審查而尚未通過時,停下來告訴使用者 PR 連結,審查通過後再次執行這個 skill 就會從這裡接續。

合併後記下合併提交的 SHA,第 6 步的 tag 要打在這個提交上:

```bash
gh pr view <發版 PR> --json mergeCommit -q .mergeCommit.oid
```

## 6. 打 tag 並建立 Release

**先向使用者確認才執行**。告訴使用者:要打的 tag、打在哪個提交、Release 的標題,
並提醒 tag 與 Release 推送後,所有能存取這個 repo 的人都看得到(公開的 repo 則是所有人),
而且推送 tag 可能會觸發部署。

```bash
git fetch origin
git tag -a vX.Y.Z <合併提交 SHA> -m "vX.Y.Z"
git push origin vX.Y.Z
gh release create vX.Y.Z --verify-tag --title "vX.Y.Z" --notes-file <暫存檔>
```

- tag 打在發版 PR 的合併提交上,不要直接用 `<main>` 目前的最新提交,
  兩者可能已經不同。這次執行有經過第 5 步就用當時記下的 SHA;
  是中斷後從這一步接續的話,用第 1 步查到的 `mergeCommit.oid`。
- 打 tag 前確認那個提交的 `CHANGELOG.md` 最上方版本就是 `X.Y.Z`:
  `git show <合併提交 SHA>:CHANGELOG.md`。對不上就停下來回報。
- Release 說明用這一版的 changelog 區段(第 4 步的暫存檔;檔案不在了就重新產生)。
  repo 沒有 `CHANGELOG.md` 時改用 `--generate-notes`。
- 版本號帶有預發布標記(例如 `1.5.0-rc.1`)時加上 `--prerelease`。
- tag 已經存在時不要移動或覆蓋它。它指向的提交不對的話,停下來回報,交給使用者決定。

使用者決定暫時不打 tag 時,仍然繼續第 7 步:主線已經有這一版的內容,
回併不需要等 tag。在回報中註明 tag 與 Release 尚未建立。

## 7. 回併:release 分支合併回 develop

版本定稿的提交(以及發版期間在 release 分支上做的修正)目前只在主線上。
不合併回 `develop` 的話,下一次發版就會衝突,所以這一步不能省略。

```bash
git fetch origin
git rev-list --count origin/develop..origin/release/vX.Y.Z
git diff $(git merge-base origin/develop origin/release/vX.Y.Z) origin/develop -- CHANGELOG.md
```

- 第二個指令回傳 0:release 分支上沒有 `develop` 缺少的提交(例如 repo 沒有
  `CHANGELOG.md` 也沒有版本檔),沒有東西要回併。用 `git push origin --delete release/vX.Y.Z`
  刪除分支後直接到第 8 步。
- 第三個指令沒有輸出:分支切出之後 `develop` 的 changelog 沒有變動,直接開回併 PR。
- 第三個指令有輸出:見下方「develop 的 changelog 在發版期間有新條目」,處理完再開回併 PR。

### develop 的 changelog 在發版期間有新條目

分支切出之後,有別的 PR 合併進 `develop` 並寫了 changelog 條目。這時不能直接合併:
git 會把兩邊的改動合在一起而不報衝突,結果卻是新條目落在 `## [X.Y.Z]` 區段裡,
被記成已經發布。所以先把 `develop` 併入 release 分支,在那裡把 changelog 整理正確:

```bash
git switch release/vX.Y.Z
git pull --ff-only
git merge --no-ff --no-commit origin/develop
```

接著修改 `CHANGELOG.md`,讓它符合:

- `## [X.Y.Z]` 區段與主線上的完全相同(對照 `git show origin/<main>:CHANGELOG.md`)。
- 分支切出之後才進 `develop` 的條目(上面第三個指令列為新增的那些行),
  連同它們的分類標題,都在 `## [Unreleased]` 底下。
- 更早的版本區段不變。

整理完用 `git diff origin/<main> -- CHANGELOG.md` 確認:差異應該只有 `Unreleased` 底下多出的條目。

```bash
git add CHANGELOG.md
git commit -m "chore(release): 將 develop 併入 release/vX.Y.Z"
git push
```

`git merge` 在 `CHANGELOG.md` 報衝突時,同樣照上面的規則整理。這是 merge-pr skill
「不自行解衝突」的唯一例外,因為結果完全由規則決定,不需要判斷。
其他檔案出現衝突時,執行 `git merge --abort`,列出衝突的檔案後停下來回報。

### 開回併 PR 並合併

```bash
gh pr create --base develop --head release/vX.Y.Z --title "chore(release): 將 vX.Y.Z 合併回 develop" --body "<說明>"
```

PR 說明寫明這是 vX.Y.Z 發版後的回併,並附上發版 PR 的連結。
標籤與負責人依第 4 步「標籤與負責人」的規則處理。

中斷後從這一步接續時,沒有第 3 步問到的答案,改為沿用發版 PR 的負責人,沒有輸出就不指派:

```bash
gh pr list --state merged --base <main> --head release/vX.Y.Z --limit 1 --json assignees -q '.[0].assignees[]?.login'
```

依 merge-pr skill 的流程合併:它會用 merge commit、刪除 `release/vX.Y.Z` 分支,
並跳過 changelog 步驟。合併前重做一次本步驟開頭的第三個指令,
等審查的期間可能又有新的 PR 進了 `develop`;有輸出就再整理一次。

需要審查而尚未通過時,停下來告訴使用者 PR 連結,審查通過後再次執行這個 skill 就會從這裡接續。

## 8. 確認結果並同步本地

```bash
git fetch origin --prune
git log --no-merges --oneline origin/develop..origin/<main>
git show origin/develop:CHANGELOG.md
```

- 第二個指令沒有輸出,代表主線上的內容都已經回到 `develop`。
  有輸出的話在回報中列出那些提交,並提醒使用者需要開 `<main>` → `develop` 的 PR 合併回來。
- `develop` 的 `CHANGELOG.md` 最上方是 `## [Unreleased]`,底下的 `## [X.Y.Z]` 區段
  與主線上的相同。對不上就在回報中說明差異。

GitHub 會顯示 `develop` 落後主線幾個提交,那些是發版 PR 的合併提交,不含任何變更,
不影響下一次發版,不用處理。

接著把本地帶到最新狀態:

```bash
git switch develop
git pull --ff-only
git fetch origin <main>:<main>
git branch -d release/vX.Y.Z
```

切換前先看 `git status`,本地有未提交的變更就不要切換,回報後交給使用者處理。
本地沒有 `release/vX.Y.Z` 分支就略過最後一個指令;`-d` 拒絕刪除時不要改用 `-D`,回報原因即可。

## 9. 回報

回覆使用者:

- 版本號與 tag
- GitHub Release 的連結
- 發版 PR 與回併 PR 的連結,以及指派的負責人
- 這一版的 changelog 內容
- 主線的內容是否都已經回到 `develop`
- 需要注意的事項(例如這次沒有更新 changelog、有 PR 未經審查、
  發版期間進 `develop` 的條目已留在 `Unreleased`)

## 不要做的事

- 不要跳過版本號與打 tag 這兩個確認點,即使使用者一開始就說「直接發版」;
  使用者明確說「不用再問我」時才可以省略。
- 不要直接推送到 `<main>` 或 `develop`。
- 不要用 squash 或 rebase 合併發版 PR 與回併 PR。
- 不要把 `develop` 直接合併進主線,發版一律經過 `release/vX.Y.Z` 分支。
- 不要在回併完成之前刪除 `release/vX.Y.Z`,也不要省略回併。
- 不要移動、覆蓋或刪除已經推送的 tag,也不要 force push tag。
- 不要刪除或重新發布已存在的 GitHub Release。
- 不要修改已發布版本的 changelog 區段,也不要改寫條目的文字。
- 不要處理 hotfix,也不要自行把主線上其他的內容合併回 `develop`;發現需要時回報給使用者。
