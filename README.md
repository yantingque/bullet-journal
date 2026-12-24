# 子彈筆記 · Personal Bullet Journal

**2.9.0｜六分類、固定任務逐次完成，以及可重現的合成資料展示**

使用原生 JavaScript、Node.js 24 與 SQLite 的單人自架工具，集中管理任務、行程、日常、筆記、日誌與專案。以人工確認的語音預覽、離線修改佇列及版本核對，處理跨裝置輸入、進度接續和同步衝突。基本展示不需要模型、GPU 或 Android SDK。

[固定版本 v2.9.0](https://github.com/yantingque/bullet-journal/tree/v2.9.0) · [專案技術報告](PORTFOLIO_REPORT.md) · [三分鐘展示](docs/interview-demo.md) · [測試範圍](docs/testing.md) · [操作手冊](docs/user-guide.md) · [安全邊界](SECURITY.md)

> 圖片、fixture、測試與 Web 程式均對應 2.9.0。GitHub 提供原始碼及本機重現方式，沒有可直接登入的公開網站。展示不讀取開發者的資料庫、筆記、帳務、健康資料、錄音或憑證；每次啟動產生新的配對碼。

`main` 另包含 2.9.0 之後的 [Windows 開機啟動去重修正](#windows-開機啟動)。固定標籤 `v2.9.0` 保留原發布內容，不包含此修正；介面與展示資料沒有因此變更。

![今日焦點、部分進度、日常目標與帳務摘要](docs/screenshots/01-main-dashboard.png)

圖說：同一份合成資料組合出任務接續位置、習慣完成度及收支資訊。

## 重現 2.9.0

需要 **Node.js 24 以上**及一般瀏覽器；Windows PowerShell、macOS／Linux shell 可使用相同命令：

```sh
git clone --branch v2.9.0 --depth 1 https://github.com/yantingque/bullet-journal.git
cd bullet-journal
npm ci
npm test
npm run demo
```

終端機列出本次的本機網址及隨機配對碼，開啟網址並輸入碼即可。沒有固定公開密碼，不必索取私人資料庫。

- `demo` 使用新的 OS 暫存目錄、隨機埠及 `scripts/demo-fixtures.mjs`，不載入正常 `data/`。
- 正常 Ctrl+C 結束會清除本次展示；異常斷電可能留下 OS 暫存資料。
- 展示關閉模型呼叫與定時提醒，不假造推論結果、不向裝置發通知。
- 不自動開啟麥克風；可貼文字測試分類。Android 的系統語音服務另需真機。

## 2.9.0 的主要變更

| 範圍 | 實際行為 |
| --- | --- |
| 六分類 | 快速記錄及語音預覽統一任務、行程、日常、筆記、日誌、專案；只呈現相關欄位。舊資料類型仍可存取。 |
| 日常入口 | 快速記錄可直接新增每天、每週指定日、每週目標或每月固定日；星期由週日開始。 |
| 課程／會議 | 作為任務或行程的內容種類；兩者切換保留開始日期、每週星期、起訖時間及選填結束日期。待定留空。 |
| 固定任務 | 「完成本次」保存該日紀錄，後續日期繼續顯示及提醒；「結束整組」在編輯視窗另行確認，可復原。 |
| 語音介面 | 只保留原文與分類結果；停頓、停止收音不會自動分類。預覽可修改，確認才批次寫入。 |
| 回顧／保存 | 每日／每週回顧計入逐次完成；日期紀錄隨版本同步及備份，衝突保留兩端供核對。 |

![原文與分類結果：固定課程及日常目標](docs/screenshots/02-voice-classification-preview.png)

圖說：每週三、五 20:00–22:00 的課程與每週五天的日常分開呈現，確認前不寫入。

![固定任務完成本次後仍保留下次排程](docs/screenshots/03-recurring-task-calendar.png)

圖說：合成課程的本次已完成，但同一每週規則仍在後續執行日顯示，不以整組完成取代單次紀錄。

## 其他工程實作

- **任務與專案**：部分完成量、接續位置、上級專案、子任務／筆記總覽、橫向時間軸；改期保留一般任務進度。
- **帳務**：整數分、轉帳、提領、手續費連動、退款、預算、固定收支、分帳戶對帳與明細篩選。
- **同步與復原**：單筆項目／帳務離線佇列、操作去重、版本衝突比較、草稿、完成／改期／封存復原。
- **會議與 AI（選用）**：IndexedDB 錄音保存、2 MiB 校驗續傳、Whisper、Ollama 摘要、時間戳播放、共用詞彙與待辦轉任務。

![提領、費用與分帳戶對帳](docs/screenshots/04-finance-reconciliation.png)

圖說：提領 1,000 元加手續費 15 元，銀行減 1,015、現金加 1,000；消費只計費用。

![刻意重現的離線版本衝突](docs/screenshots/05-sync-conflict-comparison.png)

圖說：兩個虛構版本同時保留，先匯出再選擇採用；圖中的 localhost 為新展示服務的隨機位址。

## 驗證與重新拍圖

```sh
npm ci
npm test
npx playwright install chromium
npm run test:e2e
npm run screenshots
```

Linux 缺系統函式庫時改用 `npx playwright install --with-deps chromium`。

- Node 測試包含規則與隔離 HTTP API；17 句文字語料是分類案例，不能當作 ASR 準確率。
- 五組 Playwright 套件涵蓋六分類、日常四頻率、逐次完成／復原／結束、舊通知相容、專案進度、帳務及同步衝突；另驗證五個截圖流程。
- `test:e2e` 的截圖寫入暫存目錄；`screenshots` 才更新 `docs/screenshots/` 的五張 1440×900 圖片。
- `capture-manifest.json` 記錄版本、來源及圖片雜湊，供核對，不是簽章或逐像素快照承諾。
- Windows／Ubuntu Node 與 Ubuntu Chromium 由 GitHub Actions 執行；以該提交的實際結果為準。

## 部署與限制

### Windows 開機啟動

`main` 的 `Open-AtLogin.vbs` 與 `Start-AtLogin.ps1` 提供獨立的登入啟動入口：

- 使用登入工作階段的命名 Mutex，避免啟動器同時執行兩次。
- 最多等待 15 秒讓瀏覽器還原上次視窗；已存在可見的子彈筆記 Chrome／Edge 視窗，就不新增視窗。
- 沒有視窗才呼叫原有 `desktop.mjs`，開啟桌面小視窗，並持有 Mutex 10 秒等候視窗建立。
- 執行時隱藏主控台；手動的 `Open-Journal.vbs`（完整版）及 `Open-Desktop.cmd`（小視窗）保留原用途。

從最新主分支安裝（已有專案時，先將該目錄更新至最新 `main`）：

```powershell
git clone https://github.com/yantingque/bullet-journal.git bullet-journal-latest
cd bullet-journal-latest
npm ci
```

在專案根目錄執行以下 PowerShell，建立或更新同名開機捷徑。路徑從目前安裝位置與 Node 指令取得，不需填入帳號、密碼或私人的絕對路徑：

```powershell
$journalRoot = (Get-Location).Path
$journalNode = (Get-Command node.exe -ErrorAction Stop).Source
$journalEntry = Join-Path $journalRoot 'Open-AtLogin.vbs'
if (-not (Test-Path -LiteralPath $journalEntry)) { throw '請在專案根目錄執行。' }
$journalStartup = [Environment]::GetFolderPath('Startup')
$journalShell = New-Object -ComObject WScript.Shell
$journalLink = $journalShell.CreateShortcut((Join-Path $journalStartup 'Bullet Journal.lnk'))
$journalLink.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$journalLink.Arguments = '"' + $journalEntry + '" "' + $journalNode + '"'
$journalLink.WorkingDirectory = $journalRoot
$journalLink.WindowStyle = 7
$journalLink.Save()
```

如果曾另外建立不同名稱的開機捷徑或排程，請檢查並保留一個啟動入口。程式依「子彈筆記」視窗標題辨識；未來標題改名或瀏覽器還原超過等候時間，仍可能需要調整。不會自動關閉已存在的重複視窗。

Windows 驗證指令：

```powershell
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File scripts/test-startup.ps1
```

測試涵蓋已有視窗、沒有視窗、延遲還原與跨程序同時啟動，且不開啟真實筆記畫面。本機另實測連續呼叫：第一次開啟、第二次偵測到既有視窗後略過；尚未以重新開機驗證完整登入時序。

### 一般部署限制

`npm start` 是自己的正式資料入口，會使用 `data/`，與 `npm run demo` 分開。環境變數、配對、備份與 HTTPS 見[操作手冊](docs/user-guide.md)。Windows 的桌面視窗使用 Chrome／Edge App 模式，不是 Electron／Tauri。

本版 Android 原生來源版本為 **2.7.0**，Web／服務為 **2.9.0**；不附 APK、私人簽章或模型。見 [Android 說明](android/README.md)。系統語音可能依賴手機／瀏覽器供應者，不能宣稱全部語音都在地端運行。

固定任務完成可離線排隊；新增日常與混合批次需連線，失敗保留草稿／預覽。多裝置衝突由使用者核對，不自動合併完成日期。固定排程的修改、封存與刪除仍作用於整組，沒有單次改期；跨日行程需分開安排。既有項目不能直接轉成獨立日常，請從快速記錄新增。

尚未量測 CER／WER、模型效能、使用者效率或測試覆蓋率；也未在本次驗證 Android 真機背景通知。這是單人自架工具，並非多租戶 SaaS、銀行串接或經審計的會計系統。
