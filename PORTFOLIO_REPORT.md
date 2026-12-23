# 子彈筆記｜專案技術報告

> **對應固定來源：公開標籤 [v2.6.0](https://github.com/yantingque/bullet-journal/tree/v2.6.0)。** 本報告的 Web 功能、測試與圖片皆對應同一發行來源，Android 原生容器另維持 2.2.0。
>
> 重現方式：依 README checkout tag，執行 `npm ci`、`npm test`、`npm run demo`。這是本機展示，沒有公開線上服務；模型、GPU 與 Android 真機結果不包含在基本展示承諾內。
>
> 五張圖均由新暫存 SQLite 與合成資料生成，未讀取個人筆記、帳務、錄音或配對設定。CI 的實際結果以該提交的 Actions 為準。

## 一、專案摘要（履歷精華版）

### 一句話定位

使用原生 JavaScript、Node.js 與 SQLite 建置的個人筆記與生活管理工具，將任務、專案進度、行事曆及帳務集中在同一份資料來源，透過離線佇列、版本核對與可預覽的語音輸入，處理手機與電腦切換時的重複輸入、修改衝突及進度接續問題。

### 履歷條列版

- 以 Node.js、SQLite 建置跨裝置筆記與專案進度管理。
- 實作離線佇列、版本檢查與操作去重，保留衝突修改。
- 以整數金額與原子交易處理轉帳、手續費及對帳。
- 串接 Whisper、Ollama，提供工作狀態與人工核對流程。

以上為實作成果，不代表已證明使用者效率、辨識準確率或營運規模的提升；相關數字見第四節。

## 二、技術棧與系統架構

### 來源與版本界線

本報告只分析此倉庫的子彈筆記，原始碼、測試、展示 fixture 與截圖腳本一同發佈。Web／Node 版本為 2.6.0，Android 原生容器仍為 2.2.0；APK 編號不能代表其連線載入的 Web 功能版本。

固定重現使用 `v2.6.0`，不要將未來持續更新的 main 當成固定快照。`npm run demo` 建立新暫存資料並即時產生配對碼；`npm start` 是另一條正式資料入口。基本展示不需要模型、GPU、私人資料庫或開發者的 SDK。

### 技術清單

| 分類 | 從程式與設定確認的技術 | 實際用途與限制 |
| --- | --- | --- |
| 語言 | JavaScript ES Modules、Python、Java；PowerShell、CMD、VBScript | Web／服務、轉錄子程序、Android 容器及 Windows 操作腳本。 |
| Web 前端 | HTML、CSS、原生 DOM、Fetch、hash routing | 無 React／Vue；主要畫面由 `public/app.mjs` 與功能模組組成。 |
| 後端 | Node.js ≥24；`node:http`、`node:https`、`node:sqlite`、`child_process` | 自行處理路由與驗證，沒有 Express、ORM 或微服務框架。 |
| 資料 | SQLite WAL、JSON 欄位、localStorage、IndexedDB | SQLite 保存服務端資料；localStorage 保存草稿、快取與待同步操作；IndexedDB 保存瀏覽器錄音分段。 |
| 離線外殼 | Service Worker、Web App Manifest | 快取靜態資源；資料離線保存另由同步模組負責。 |
| 短句語音 | Web Speech API、規則解析、共用詞彙表 | 瀏覽器轉文字後再分類；程式未設定 `processLocally`，不能宣稱這條路徑完全離線或全在地端辨識。 |
| 錄音與轉錄 | MediaRecorder、Web Audio、faster-whisper、CTranslate2、PyAV | 錄音、音訊混合與本地 Whisper 轉錄。Python 檔有這些 import，但主專案尚無對應版本鎖定的 requirements 檔。 |
| 本地模型服務 | Ollama HTTP API | 文字修飾、摘要及圖片解析呼叫；模型名稱由設定載入，沒有在專案內訓練模型。不能僅從程式碼確認使用者當下啟用的模型或 GPU。 |
| 提醒 | `web-push` 3.6.7（optional）、Android Notification／AlarmManager／JobScheduler | Web 推播及原生提醒；不等於所有手機上都能準時送達。 |
| Android | Java 17、AGP 8.9.2；minSdk 26、compileSdk／targetSdk 35；JUnit 4.13.2 | WebView 顯示共用網頁，原生層負責通知、背景同步與橋接；不是 Kotlin／Compose 或全原生畫面。 |
| Windows 桌面 | Chrome／Edge `--app`、Node 啟動器 | 隱藏網址列的瀏覽器視窗；不是 Electron／Tauri。 |
| 驗證工具 | Node `assert`、Playwright Core、Android JVM 測試 | 整合測試實際啟動隔離服務；本次未重跑 Android 建置或真機測試。 |

依據：[package.json](./package.json)、[server.mjs](./server.mjs)、[轉錄程式](./transcribe-meeting.py)、[Android 設定](./android/app/build.gradle)、[桌面啟動器](./desktop.mjs)。

### 資料流與模組職責

```text
瀏覽器／Windows App 視窗／Android WebView
  → public/app.mjs 與功能介面
  → sync-engine.mjs：可離線的單筆任務、帳務操作
       ├─ 可連線：HTTP API
       └─ 斷線：本機快取與待送佇列 → 重連重送／衝突核對
  → server.mjs：授權、版本檢查、輸入驗證、操作去重
  → 領域邏輯與 SQLite → 回傳狀態 → 更新介面

短句語音／辨識文字
  → 詞彙校正 → quick-capture-model.mjs、voice-work.mjs
  → 專案／子任務／日期／進度預覽 → 人工確認
  → /api/quick-batch：整批驗證與保存

會議錄音
  → recording-store.mjs：IndexedDB 分段保存
  → audio-parts.mjs：分段校驗、續傳、完成組裝
  → ai-jobs.mjs：排隊／執行／完成／失敗／取消
  → Python Whisper 轉錄／Ollama 分段摘要
  → 逐字稿、時間戳播放、校正及待辦預覽
```

快速新增批次不屬於單筆離線重播的範圍；連線失敗時保留預覽，依同一批次識別碼重試，不能宣稱所有 API 都有離線同步。

| 模組 | 職責 |
| --- | --- |
| `public/task-progress.mjs`、`voice-work.mjs` | 完成量驗證、任務比例、專案平均進度、接續文字與語音規劃；經過幾天不會自動增加進度。 |
| `public/finance-model.mjs`、`finance-history.mjs` | 金額與帳務規則、轉帳手續費連結、每個帳戶各自核對、明細搜尋與篩選。 |
| `public/drafts.mjs`、`undo.mjs`、`sync-center.mjs` | 草稿恢復、有限時間內復原操作，以及衝突雙版本對照。 |
| `ai-jobs.mjs`、`ai-runtime.mjs` | 持久化 AI 工作狀態、取消／重試與執行裝置資訊；不是前端虛構倒數進度。 |
| `public/transcript-player.mjs`、`transcript-diff.mjs` | 時間戳連動播放；以有上限的詞級 Myers diff 提出校正詞候選，經勾選加入共用詞彙。 |
| `backups.mjs`、`full-backup.mjs` | JSON／完整備份、校驗、預覽版本核對、安全副本與還原；完整格式另外包含錄音與工作紀錄。 |
| `android/.../MainActivity.java`、`SyncJob.java`、`JournalNotices.java` | 限定 HTTPS origin 的 WebView 橋接、背景抓取快照、本機通知排程與操作。 |

這是單人、自行架設服務的架構，並非多租戶 SaaS；SQLite 與備份未見應用層加密，傳輸授權也不代表儲存檔案已加密。Android 背景同步設定週期為 15 分鐘，提醒使用非精確排程；電腦關機後無法取得新的服務端變更。模型服務的摘要只回報階段／耗時及已處理分段，沒有精確百分比時保留未知狀態。

### 介面與工程視覺佐證

五張圖均來自**v2.6.0 的隔離展示環境**，統一 **1440×900**，沒有拼造模型結果或使用個人資料。截圖腳本為 [capture-screenshots.mjs](./docs/capture-screenshots.mjs)，來源與圖片雜湊記錄於 [capture-manifest.json](./docs/screenshots/capture-manifest.json)。同一 tag 的 `npm run screenshots` 可重新生成圖片；日期與系統字型可能不同，並非逐像素快照承諾。

![今日總覽：專案接續位置、任務、日常目標與帳務](./docs/screenshots/01-main-dashboard.png)

圖說：同一份服務資料組合出今日焦點、部分進度與帳務摘要，讓使用者不必分別開啟多個清單。

![語音輸入後的專案與子任務預覽](./docs/screenshots/02-voice-project-preview.png)

圖說：一句話被拆成有歸屬的專案與子任務，顯示日期、2／5 格及接續位置，確認前不寫入。

![專案的整體完成度與子任務](./docs/screenshots/03-project-progress.png)

圖說：專案完成度包含各子任務的部分完成量，並同時呈現下一項任務與從哪裡接續。

![帳戶對帳與提領手續費明細](./docs/screenshots/04-finance-reconciliation.png)

圖說：提領本金、費用與帳戶核對分開呈現，實際餘額輸入只比較差額，不會直接改帳。

![離線修改與服務端版本比較](./docs/screenshots/05-sync-conflict-comparison.png)

圖說：以虛構筆記重現 HTTP 409 衝突，保留兩端內容，先匯出再決定採用版本；這是刻意觸發的防呆狀態。

## 三、核心技術亮點與工程決策

下述取捨由現有程式推導；未發現可證明曾比較所有替代方案的正式決策紀錄或效能實驗。

### 1. 離線修改、版本衝突與重送去重

**問題／限制：** 手機斷線、兩台裝置修改同一項目，或服務已保存但回覆遺失，分別可能造成輸入消失、覆寫或重複新增。`navigator.onLine` 為真也不代表本機服務可連線。

**實作方案：**

- `public/sync-engine.mjs` 的 `offlineRequest()`、`optimistic()`、`flushOffline()` 將單筆任務及帳務修改放入本機佇列；以實際 HTTP 結果判斷連線。
- 可用時以 Web Locks 序列化同來源操作；不支援時退回同一 JavaScript 執行環境的 Promise 鎖，不能聲稱 fallback 同樣具備跨分頁互斥。
- 服務端依 `version` 拒絕過期寫入，回傳 409；操作識別碼與批次 fingerprint 用來核對重送內容。還原後另有 epoch，避免沿用舊操作。
- 衝突依項目分組，沒有衝突的其他修改可繼續處理。`sync-center.mjs` 提供本機／服務端對照，匯出後才開放採用或另存；帳務不自動複製以免重複入帳。

依據：[sync-engine.mjs](./public/sync-engine.mjs)、[sync-center.mjs](./public/sync-center.mjs)、`server.mjs` 的 `recordOperation()`、`/api/item`、`/api/quick-batch`。

**取捨與效益：** 採服務端權威版本與人工解衝突，行為較容易核對；代價是衝突無法自動語意合併，瀏覽器儲存也有容量與清除風險。它不是 CRDT 或多人即時協作。這次隔離測試重現了斷線、同項目衝突及回覆遺失，確認資料保留與重送規則；不等於證明任何情況都不會遺失資料。

### 2. 帳務用整數與明確操作維持一致性

**問題／限制：** 轉帳本金若列為消費，支出會被高估；手續費若與本金分次保存，可能只成功一筆。核對轉出銀行也不能代表已清點現金。

**實作方案：**

- `cents()` 解析最多兩位小數，改以安全整數保存與運算，避開直接累加浮點金額。
- `mutateFinance()` 先複製資料、執行領域規則並完整驗證；`transaction-with-fee` 將本金與費用當成同一操作，費用用 `feeForId` 連回原交易。
- 金額、日期或帳戶變更後清除該筆核對；備註修改保留核對。轉帳兩端各自保存 `reconciled[accountId]`。
- `/api/finance` 核對整份帳務版本，配合 SQLite 交易與操作去重保存結果。餘額校正新增調整明細，保留原交易。

依據：[finance-model.mjs](./public/finance-model.mjs) 的 `cents()`、`mutateFinance()`、`isReconciled()`；[finance-history.mjs](./public/finance-history.mjs)、`server.mjs` 的 `/api/finance`。

**取捨與效益：** 集中式帳務規則易在前後端共用並驗證。例如模擬提領 1,000 元、費用 15 元，銀行減 1,015、現金加 1,000，消費只算 15。代價是目前帳務仍為整包 JSON、整體版本衝突；不是雙式簿記或銀行串接系統，也沒有完成財務審計。

### 3. 將語音辨識、規則解析與模型工作分層

**問題／限制：** 中英夾雜的辨識可能失真；模型也可能改動數字或日期。長錄音若綁在一個無回饋請求，使用者無法判斷處理中、失敗或瀏覽器已中斷。

**實作方案：**

- 短句輸入先由 Web Speech API 產生文字，再以 `parseQuickCapture()`、`spokenWorkProgress()` 拆出專案、子任務、數量、日期及接續位置；預覽能修改與取消。新專案未勾選時，阻止子任務誤存。
- 結構化專案名稱、進度與接續不由標題修飾覆寫；確認後才經 `/api/quick-batch` 整批驗證。缺少總量會要求補齊，不自行猜分母。
- 長錄音由 IndexedDB 分段保存，再以 2 MiB 分段與 SHA-256 校驗續傳。`createAIJobs()` 將狀態保存在 SQLite，以單一執行槽處理佇列，支援取消、重試與超時；服務重啟會將原 running 工作標為失敗，不假裝已接續完成。
- Python 轉錄器在 auto 模式依音長超過 30 秒及 CUDA 可用性決定是否嘗試 GPU，失敗可回退 CPU；這是程式門檻，不是已驗證的最佳切換點。Ollama 摘要按文字分段，模型選擇與資源配置由其服務處理。
- 時間戳可連動錄音核對，詞級差異候選由使用者勾選後加入共用詞彙表。

依據：[quick-capture-model.mjs](./public/quick-capture-model.mjs)、[voice-work.mjs](./public/voice-work.mjs)、[recording-store.mjs](./public/recording-store.mjs)、[ai-jobs.mjs](./ai-jobs.mjs)、[transcribe-meeting.py](./transcribe-meeting.py)、[transcript-diff.mjs](./public/transcript-diff.mjs)。

**取捨與效益：** 規則確保已支援語句的數字與結構可核對，模型用於轉錄與內容整理，人工負責採用；代價是口語變體需要擴充語料，規則與模型都不保證正確。這是既有模型的應用整合，沒有微調、訓練自訂 ASR，也不能宣稱已降低多少辨識錯誤率。

## 四、待補齊與可優化清單（面試防禦用）

### 本次實際驗證與證據界線

發佈整理時重新啟動隔離服務，確認能登入、建立虛構資料並操作五個畫面，瀏覽器沒有收到 pageerror；另完成下列可攜測試入口：

```powershell
npm ci
npm test
npx playwright install chromium
npm run test:e2e
```

測試涵蓋語音預覽、父子歸屬、數量驗證、原子保存、帳戶核對、衝突與重送；它們不是語音辨識準確率測試，也不構成覆蓋率數字。Android 真機通知、長錄音 CPU／GPU 效能與長期資料規模，這次未測。

### 最值得補的三組指標

| 指標 | 目前能寫的結論 | 本地量測方法 |
| --- | --- | --- |
| 語音結構解析正確率與新增耗時 | **[待補充數據]** | 建立至少 50 句含取消、跨日、中英術語、父子任務與進度的標註語料；比對分類、parentId、日期、done／total、next。分開量「辨識文字→解析」及「真實錄音→辨識→解析」；用 `performance.now()` 記錄 p50／p95，列明句長與瀏覽器。 |
| 同步重送正確性與恢復耗時 | **[待補充數據]** | 以 Playwright 對 `item`、`finance`、`quick-batch` 分別執行至少 100 次斷線、409 與已提交但丟失回覆的案例。統計最終筆數、重複筆數、未解衝突數與恢復 p50／p95；寫明斷線長度與資料量，不能只報「通過率 100%」。 |
| 本地轉錄速度與中英辨識品質 | **[待補充數據]** | 固定模型與人工逐字稿，用同一批 1／10／30 分鐘音檔分別測 CPU、CUDA；記錄硬體、模型、冷／熱啟動、耗時／音長比 RTF，以及中文 CER／英文 WER。可用 PowerShell `Measure-Command` 包住轉錄指令，或 Python `time.perf_counter()` 計時；實際執行入口為 `transcribe-meeting.py <model_path> <audio_path>`。 |

不要將規則測試案例數、程式行數或排版檢查畫面數換算成覆蓋率、使用者效率或模型準確率。

### 兩項明顯技術債與面試回答方向

**1. 模組邊界與資料存取仍偏集中。**

本次檔案計數：`public/app.mjs` 2,489 行、`server.mjs` 1,232 行。畫面、事件與服務路由仍集中；`readItems()` 讀出全部 entries 再解析 JSON，全站搜尋也在記憶體篩選，帳務保存整份 JSON。小型單人資料容易部署，但不能據此宣稱可承受大量併發或大量資料。

下一步先按任務、帳務、錄音、授權拆 application service 與 repository，保留既有 API／回歸案例；再以實測決定是否為日期、parentId 及搜尋建立欄位／索引或 SQLite FTS。**面試追問：**「為什麼沒有直接用資料庫查詢？」可回答目前優先讓個人應用的規則與部署簡單，但清楚知道全量讀取與同步 SQLite 呼叫的擴充邊界，尚未完成容量驗證。

**2. 選用模型與 Android 的環境驗收仍未完整。**

本次已加入 lockfile 鎖定的 Playwright、可攜測試、合成展示與 CI，解除了依賴私人工作目錄才能重現的問題。但 Python 轉錄環境沒有完整版本鎖定，GPU 相依函式庫與本地模型須自行準備；Android SDK、簽章及真機通知也沒有納入這次 CI。

下一步為模型建立獨立環境規格及固定語料效能驗收，為 Android 加上可攜建置與真機測試矩陣；與無模型基本展示分開公布。**面試追問：**「所有功能都能一鍵重現嗎？」基本合成展示和自動化測試已有命令；模型推論、GPU 與手機背景提醒仍需另備環境，不能用 Web 測試替代。

### 從固定公開版本重現

依 README checkout `v2.6.0`。展示服務會建立新的暫存 SQLite、隨機埠與本次配對碼，不接既有服務。原始碼、fixture、圖片及產生腳本位於同一發行來源。

```sh
npm ci
npm test
npm run demo
```

正常 Ctrl+C 結束清除暫存展示。要重跑瀏覽器驗收或產生圖片：

```sh
npx playwright install chromium
npm run test:e2e
npm run screenshots
```

Linux 系統依賴可使用 `npx playwright install --with-deps chromium`。輸出為 `docs/screenshots/`，manifest 記錄圖片與關鍵來源雜湊。日期、隨機埠及字型依環境不同；這是功能重現，不是逐像素保證。CI 實際結果以固定提交的 Actions 為準。
