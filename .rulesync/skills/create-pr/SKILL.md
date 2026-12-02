---
name: create-pr
description: "為目前分支建立 GitHub Pull Request:檢查分支狀態、推送、依完整 diff 撰寫標題與說明,再用 gh CLI 開 PR。使用者說「開 PR」「建立 PR」「發 PR」「送 PR」「create a pull request」「open a PR」或要求把目前的工作送審時使用。"
targets: ["*"]
compatibility: "需要 git 與已登入的 GitHub CLI (gh)"
claudecode:
  argument-hint: "[base-branch] [--draft]"
codexcli:
  short-description: 為目前分支建立 GitHub Pull Request
---

# 建立 Pull Request

為目前所在的分支開一個 GitHub PR。PR 的讀者是沒看過這段對話的 reviewer,
所以標題與說明必須能獨立說明「改了什麼、為什麼改、怎麼驗證」。

使用者若有指定目標分支、草稿(draft)、reviewer 或 label,以使用者的指定為準。

## 1. 檢查現況

先一次收集需要的資訊,不要邊做邊猜:

```bash
git status --short
git branch --show-current
git remote -v
gh auth status
```

遇到以下情況就停下來告訴使用者,不要自行繞過:

- **目前在 `main`、`master` 或 `develop`**:不要從這些分支直接開 PR,
  也不要自作主張建新分支把提交搬過去。說明情況並詢問要用什麼分支名稱,
  詢問時提議一個 `<類型>/<描述>` 格式的名稱:類型用提交訊息的類型,
  描述用英文小寫、單字之間用 `-` 連接,例如 `feat/export-csv`。
- **有未提交的變更**:列出檔案,詢問要一併提交、暫存(stash)還是不納入。
  不要自動 `git add -A`,以免把不相干或敏感的檔案帶進 PR。
- **沒有設定 remote,或 `gh` 未登入**:說明缺什麼,請使用者處理。
- **這個分支已經有開啟中的 PR**(`gh pr view` 查得到):回報既有 PR 的連結,
  詢問是要更新它的說明還是另有打算,不要重複開。

## 2. 決定目標分支

依序判斷,取第一個成立的:

1. 使用者指定的分支。
2. remote 上有 `develop` 就用 `develop`。
3. repo 的預設分支:`gh repo view --json defaultBranchRef -q .defaultBranchRef.name`。

以下用 `<base>` 代表目標分支。

## 3. 讀完整的變更內容

PR 說明要涵蓋分支上的**所有**提交,不是只有最後一個:

```bash
git fetch origin <base>
git log --oneline origin/<base>..HEAD
git diff origin/<base>...HEAD --stat
git diff origin/<base>...HEAD
```

如果 `git log` 是空的,代表沒有東西可以開 PR,回報後結束。

diff 很大時先看 `--stat` 掌握範圍,再挑重點檔案細讀;
說明裡不要寫自己沒讀過的變更。

## 4. 撰寫標題與說明

**語言**:跟隨這個 repo 既有的提交訊息與 PR 所用的語言。

**標題**

- 沿用 repo 的提交慣例;看不出慣例時用 Conventional Commits
  (`feat:`、`fix:`、`chore:`、`docs:`、`refactor:`、`test:`)。
- 70 個字元以內,描述結果而不是過程。細節放說明,不要塞進標題。

**說明**

repo 內若有 PR 範本(`.github/pull_request_template.md`、
`.github/PULL_REQUEST_TEMPLATE/`、`docs/pull_request_template.md`),
照範本的章節填寫,不適用的章節寫「無」而不是刪掉。

沒有範本時使用下列結構:

```markdown
## 摘要

一到三句話:這個 PR 做了什麼、為什麼需要。

## 變更內容

- 依主題條列主要變更,不要逐檔案流水帳

## 驗證方式

- 實際執行過的檢查與結果(測試、lint、手動操作)
- 沒有驗證到的部分要明講

## 備註

需要 reviewer 特別注意的地方、已知限制、後續工作。沒有就省略這一節。
```

撰寫原則:

- 只寫 diff 裡真的有的東西。沒跑過的測試不要寫成跑過。
- 有對應的 issue 就用 `Closes #123` 或 `Refs #123` 連結。
- 破壞性變更、資料庫 migration、需要手動操作的部署步驟,放在摘要最前面。

## 5. 選擇標籤與負責人

建立 PR 之前,確認要加的標籤與負責人(assignee)。兩者都需要問使用者時,
放在同一次詢問裡一起問完,不要分兩次打斷。

### 標籤

每個 repo 的標籤都不一樣,所以不要假設有哪些標籤可用,每次都查這個 repo 實際有的:

```bash
gh label list --limit 100 --json name,description
```

依情況處理:

- **使用者已經指定標籤,或已經說不要標籤**:照做,不用再問。
- **repo 沒有任何標籤**:不問標籤。
- **其他情況**:問使用者要加哪些標籤,問完才建立 PR。

詢問時:

- 選項只能來自上面查到的清單。對照每個標籤的名稱與說明,
  挑出和這個 PR 的變更性質相關的幾個(通常二到四個),不要把整份清單丟給使用者。
- 把最合適的排在最前面,並標明是建議。沒有任何標籤明顯合適時照樣問,
  但說明這一點,並建議不加。
- 一定要提供「不加標籤」的選項。
- 可以複選。
- 使用者回答的標籤不在你列的選項裡,但 repo 有這個標籤,就照使用者說的加。

不要建立 repo 裡沒有的標籤。使用者要的標籤不存在時,告訴他並列出相近的既有標籤。

無法詢問使用者時(例如非互動執行),不加標籤,並在回報中註明。

### 負責人

能被指派的人由 repo 的權限決定,所以同樣先查這個 repo 實際可以指派的人,以及自己是誰:

```bash
gh api "repos/{owner}/{repo}/assignees" -q '.[].login'
gh api user -q .login
```

依情況處理:

- **使用者已經指定負責人,或已經說不指派**:照做,不用再問。
- **其他情況**:問使用者要指派給誰,問完才建立 PR。

詢問時:

- 把「指派給自己」排在最前面,並標明是建議。開 PR 的人通常就是負責把它推進到合併的人。
- 選項放得下時,把其他可指派的人也列出來;放不下就把帳號寫在問題裡,
  讓使用者直接回答。
- 一定要提供「不指派」的選項。
- 可以複選。
- 使用者回答的人不在可指派的名單裡,就告訴他這個帳號無法被指派,不要硬加。

無法詢問使用者時(例如非互動執行),不指派,並在回報中註明。

## 6. 推送並建立 PR

```bash
git push -u origin HEAD
```

說明內容用 heredoc 傳入,避免引號與換行被 shell 吃掉:

```bash
gh pr create --base <base> --title "<標題>" --body "$(cat <<'EOF'
<說明>
EOF
)"
```

- 使用者要求草稿,或工作明顯還沒完成時,加上 `--draft`。
- 第 5 步選定的標籤,每個各用一個 `--label "<名稱>"` 帶上。
- 第 5 步選定的負責人,每個各用一個 `--assignee "<帳號>"` 帶上;指派給自己時用 `--assignee "@me"`。
- 使用者有指定才加 `--reviewer`,不要自己指派審查者。

## 7. 回報

回覆使用者 PR 連結、目標分支、標題、加上的標籤與負責人,以及說明中列為「未驗證」的項目。

## 不要做的事

- 不要 force push(`--force`、`--force-with-lease`),除非使用者明確要求。
- 不要直接推送到 `main`、`master`、`develop`。
- 不要開啟 auto-merge,也不要自行合併 PR。
- 不要為了讓 PR 開得成而跳過 hook(`--no-verify`)或修改 CI 設定。
