# 子彈筆記｜專案技術報告

> **對應固定來源：[v2.9.0](https://github.com/yantingque/bullet-journal/tree/v2.9.0)。** Web／Node 版本為 2.9.0，Android 原生來源為 2.7.0。程式、fixture、測試與五張圖片來自同一發行來源。
>
> 依 README 執行 `npm ci`、`npm test`、`npm run demo` 可在本機重現；沒有公開線上登入服務，也不需要開發者的資料庫、密碼、模型或 GPU。

## 一、專案摘要（履歷精華版）

### 一句話定位

以原生 JavaScript、Node.js 24 與 SQLite 建置的個人自架管理工具，透過六分類、可預覽的口語輸入、逐次完成的固定任務與離線版本核對，處理手機及電腦切換時的重複輸入、進度接續與修改衝突。

### 履歷條列版

- 以 Node.js、SQLite 建置六分類與跨裝置任務管理。
- 以每週規則及日期紀錄區分單次完成與整組結束。
- 實作離線佇列、版本核對與操作去重，保留衝突修改。
- 建立隔離展示、合成截圖及 Windows／Linux 自動測試。

以上描述實作行為，不代表使用者效率或模型準確率的量化提升。

## 二、技術棧與系統架構

### 技術清單

| 分類 | 從程式／設定確認的技術 | 使用方式與限制 |
| --- | --- | --- |
| 語言 | JavaScript ES Modules、Python、Java；PowerShell、CMD、VBScript | Web／服務、轉錄子程序、Android 容器及 Windows 啟動腳本。 |
| Web | HTML、CSS、原生 DOM、Fetch、hash routing | 無 React／Vue；`public/app.mjs` 與功能模組組成畫面。 |
| 服務端 | Node.js ≥24；`node:http`、`node:https`、`node:sqlite`、`child_process` | 自行處理路由及輸入驗證，無 Express／ORM。 |
| 資料 | SQLite WAL、JSON 欄位、localStorage、IndexedDB | SQLite 存正式資料；localStorage 存草稿與待傳操作；IndexedDB 存錄音片段。 |
| PWA／桌面 | Service Worker、Web App Manifest；Chrome／Edge `--app` | 靜態外殼與資料同步分開；桌面不是 Electron／Tauri。 |
| 短句語音 | Web Speech API；Android SpeechRecognizer；規則解析 | `manual-speech.mjs` 控制收音、累加及手動分類；系統辨識服務可能連網，不能宣稱全部在地端。 |
| 會議與本地模型 | MediaRecorder、Web Audio、faster-whisper、CTranslate2、PyAV、Ollama HTTP | 轉錄、音訊混合、摘要及圖片解析；使用既有模型，沒有自行訓練或微調。Python 依賴未完整鎖版。 |
| 提醒 | optional `web-push` 3.6.7；Notification／AlarmManager／JobScheduler | 服務與原生提醒不等於所有手機都能準時送達。 |
| Android | Java 17、AGP 8.9.2、SDK 35、minSdk 26；JUnit 4.13.2 | 2.7.0 WebView 容器與通知／語音橋接；本次未重建或完成真機驗收，不附 APK。 |
| 測試 | Node test／assert；Playwright 1.65.1；GitHub Actions | 鎖版瀏覽器測試工具；隔離服務與合成資料，不依賴私人工作目錄。 |

依據：[package.json](./package.json)、[server.mjs](./server.mjs)、[Android 設定](./android/app/build.gradle)、[轉錄程式](./transcribe-meeting.py)、[桌面啟動器](./desktop.mjs)。

### 資料流與主要模組

```text
瀏覽器／Windows App 視窗／Android WebView
  → app.mjs：六分類表單與操作
  → sync-engine.mjs：單筆項目／帳務的快取、佇列、重送
  → server.mjs：授權、輸入與版本檢查、交易、去重
  → SQLite → 回傳狀態 → 畫面／提醒快照

語音或貼上的文字
  → manual-speech.mjs：收音累加，停頓不自動分類
  → quick-capture-model.mjs、spoken-event.mjs、voice-work.mjs
  → capture-category.mjs：六分類及相關欄位切換
  → 原文／結果預覽 → 人工確認 → /api/quick-batch

固定任務
  → event-schedule.mjs：每週規則＋可見日期展開
  → 完成本次：occurrenceDone 加入執行日期，主項目維持開啟
  → 行事曆／今日待辦／提醒／回顧判斷該日狀態
  → 明確 endSeries 命令才結束整組

會議錄音
  → recording-store.mjs：IndexedDB 分段保存
  → audio-parts.mjs：2 MiB 校驗續傳與組裝
  → ai-jobs.mjs：持久佇列、狀態、取消／重試
  → Python Whisper／Ollama → 逐字稿、時間戳播放與待辦預覽
```

| 模組 | 職責 |
| --- | --- |
| `capture-category.mjs`、`quick-capture.mjs` | 六分類、日常驗證、類別切換保存草稿、確認後批次保存。 |
| `event-schedule.mjs`、`model.mjs`、`android-model.mjs` | 每週規則、逐次完成日期、今日清單、提醒與 Android 快照。 |
| `task-progress.mjs`、`voice-work.mjs` | 一般任務數量／百分比、專案進度、接續位置及口語規劃。 |
| `finance-model.mjs`、`finance-history.mjs` | 整數分、費用與本金連結、分帳戶核對、明細查詢。 |
| `drafts.mjs`、`undo.mjs`、`sync-center.mjs` | 草稿、限時復原及本機／服務端衝突對照。 |
| `transcript-player.mjs`、`transcript-diff.mjs`、`meeting-actions.mjs` | 時間戳核對、詞級校正候選及可回連來源的會議待辦。 |
| `backups.mjs`、`full-backup.mjs` | JSON／完整備份、校驗、預覽、安全副本及還原。 |
| `android/` | HTTPS origin 限制的 WebView、SpeechRecognizer、背景快照與通知。 |

SQLite 與備份未見應用層加密；傳輸授權不代表儲存資料已加密。這是單人自架應用，不是多租戶 SaaS。單筆項目／帳務可離線排隊；日常新增及混合批次失敗保留草稿，需要連線確認，不能宣稱所有 API 都有離線重送。

### 介面與功能佐證

五張圖均由本 tag 的隔離服務與 `scripts/demo-fixtures.mjs` 產生，統一 1440×900；沒有個人筆記、真實帳務、健康、錄音或憑證。日期與字型可隨環境不同。圖片及關鍵來源雜湊見 [manifest](./docs/screenshots/capture-manifest.json)，腳本為 [capture-screenshots.mjs](./docs/capture-screenshots.mjs)。

![首頁：工作量進度、日常與收支](./docs/screenshots/01-main-dashboard.png)

圖說：抽屜完成 2／5 格與接續位置來自模擬資料，不以經過天數推算進度。

![原文與分類結果](./docs/screenshots/02-voice-classification-preview.png)

圖說：固定課程與每週習慣分開預覽，20:00–22:00 與期間可在確認前核對。

![固定任務逐次完成](./docs/screenshots/03-recurring-task-calendar.png)

圖說：本次完成紀錄和後續週期同時存在，避免按完成就把整組安排關閉。

![本金、手續費及對帳](./docs/screenshots/04-finance-reconciliation.png)

圖說：提領與費用連動保存，各帳戶的核對狀態分開計算。

![離線與服務端版本對照](./docs/screenshots/05-sync-conflict-comparison.png)

圖說：刻意以虛構筆記重現版本衝突，保留兩邊文字供使用者核對；localhost 是新展示服務位址。

## 三、核心技術亮點與工程決策

### 1. 離線修改、版本核對與重送去重

**問題／限制：** 回應遺失不代表寫入失敗；手機與電腦同時改一筆資料時，直接採用最後回應會丟失內容。

**實作方案：** `sync-engine.mjs` 以 localStorage 保存快取及待送操作，用 Web Locks／串列處理降低同裝置競態。服務端檢查 version，過期回覆 HTTP 409；衝突中心保留本機與服務端版本，先匯出再選擇採用或另存。單筆操作使用 operationId，批次使用 requestId、fingerprint 與 restore epoch，已提交但回應遺失時可確認同批結果。`/api/quick-batch` 在整批驗證後以 SQLite transaction 保存；無效子項不會只寫入半個專案。

依據：[sync-engine.mjs](./public/sync-engine.mjs)、[sync-center.mjs](./public/sync-center.mjs)、[server.mjs](./server.mjs) 的 `/api/quick-batch`／`client_operations`。

**取捨與效益：** 部署和衝突核對較直接，避免默默覆寫；代價是需要使用者處理衝突，不是 CRDT。兩台裝置各自新增完成日期時，也沒有自動集合合併。帳務維持整份 JSON 的版本核對，而非逐列合併。

### 2. 一組每週規則，搭配獨立日期完成紀錄

**問題／限制：** 將固定任務存成一筆 status=done，會讓未來所有日期消失；預先生成無限子任務則會持續增加資料，且難以處理整組修改。

**實作方案：** `normalizeEventSchedule()` 驗證開始日期、每週星期、選填結束日與起訖時間。`expandEventItems()` 只展開查詢範圍，單次最多 370 天；資料庫保留主項目與規則。`completeOccurrence()` 去重保存 occurrenceDone 日期陣列，`occurrenceItem()` 產生當日狀態，主項目仍開啟。提醒按日期建立識別碼；回顧依完成日期統計。整組結束是獨立命令，舊手機提交 status=done 時由服務端轉為單次完成。`undoableChange()` 與備份一併保存完成日期。

依據：[event-schedule.mjs](./public/event-schedule.mjs)、[model.mjs](./public/model.mjs)、[android-model.mjs](./public/android-model.mjs)、[undo.mjs](./public/undo.mjs)、[backups.mjs](./backups.mjs)。

**取捨與效益：** 將「排程規則」「某次完成」「整組生命週期」分開，不必為無限週期建立無限資料。代價是完成紀錄仍在主項目的 JSON 陣列，長期歷史與多裝置合併有擴充空間；修改、封存、刪除仍影響整組，尚無單次改期或跨日行程。

### 3. 語音轉文字與結構化提交分開

**問題／限制：** 使用者停頓可能只是思考；中英術語可能誤聽；模型改寫也可能改動數字與日期。直接把辨識結果保存，難以核對。

**實作方案：** `manual-speech.mjs` 處理累加、停止與取消，收音結束不自動分類。`parseQuickCapture()`、`parseSpokenEvent()` 及 `spokenWorkProgress()` 解析日期、課程、進度與父子關係；`capture-category.mjs` 統一六分類，切換任務／行程保留排程，日常另用習慣規則。介面只保留原文及分類結果，使用者修改後確認才寫入；缺總量不猜分母。長錄音另由 IndexedDB、分段續傳及持久 AI 佇列處理，可用時間戳播放與勾選詞彙校正核對，不把模型輸出當成確定事實。

依據：[manual-speech.mjs](./public/manual-speech.mjs)、[quick-capture-model.mjs](./public/quick-capture-model.mjs)、[spoken-event.mjs](./public/spoken-event.mjs)、[capture-category.mjs](./public/capture-category.mjs)、[ai-jobs.mjs](./ai-jobs.mjs)。

**取捨與效益：** 先明確呈現將寫入的欄位，基本分類不需要模型；代價是口語變體仍需測試與人工核對。混合句的分類意圖偵測仍有全句預設，後段明說另一分類可能影響前段，不能保證任意句子都正確。系統語音與本地轉錄是不同路徑，沒有自訂 ASR 訓練或準確率提升的實測證據。

## 四、待補齊與可優化清單（面試防禦用）

### 實際驗證及證據界線

公開來源的 `npm test` 包含 32 個通過、0 個失敗；其中 17 句為文字分類案例，不是模型辨識率或覆蓋率。`npm run test:e2e` 執行五組瀏覽器套件及五個合成截圖流程，驗證六分類、日常四頻率、逐次完成／復原／整組結束、舊通知指令相容、回應遺失、離線重送、備份、專案及帳務。固定提交的跨平台結果以 GitHub Actions 為準，見[測試文件](./docs/testing.md)。

本次沒有重建 Android、實機驗證推播、量測模型 GPU／CPU 或用私人健康圖片測準確度。基本展示關閉模型與定時通知，不假造推論結果。

### 量化數據補充建議

| 指標 | 可寫的數據 | 本地量測方法 |
| --- | --- | --- |
| 文字解析與新增耗時 | [待補充數據] | 擴充至少 50 句標註語料，分別比對 type、日期、星期、進度與歸屬；以 performance.now() 量 p50／p95，列明句長與瀏覽器。真實錄音另測，不能混為同一準確率。 |
| 同步恢復與重複寫入 | [待補充數據] | Playwright 對 item、finance、quick-batch 各做至少 100 次斷線、409 及提交後遺失回應；統計最終筆數、重複數、未解衝突及恢復 p50／p95。 |
| 本地轉錄速度與中英品質 | [待補充數據] | 同一批 1／10／30 分鐘人工標註音檔分別測 CPU／CUDA；記錄硬體、模型、冷熱啟動、RTF、中文 CER／英文 WER。入口為 transcribe-meeting.py <model_path> <audio_path>。 |

不能把案例數、頁面檢查數或程式行數換算成使用者效率或測試覆蓋率。

### 兩項技術債與面試追問

**1. 集中式畫面、路由及 JSON 資料存取。** `app.mjs` 與 `server.mjs` 仍較集中；`readItems()` 全量讀取 entries，搜尋在記憶體篩選，帳務和完成日期也保存在 JSON。應先按任務、帳務、錄音拆 application service／repository，再以資料量實測決定日期索引、FTS 或完成紀錄獨立資料表。面試可說明目前以單人部署簡單為取捨，尚未證明大量資料與併發容量。

**2. 選用模型與 Android 的驗收環境未完整鎖定。** Node／Playwright 有 lockfile 與 CI，但 Python 模型環境、CUDA、Android SDK、簽章及真機通知未納入同一驗收。下一步建立獨立環境規格、固定錄音語料及真機測試矩陣，與無模型基本展示分開公布。面試若問「能否全部一鍵重現」，基本展示與自動化測試可以依命令執行，模型推論和手機背景行為仍需另備環境。

### 重現命令

```sh
npm ci
npm test
npm run demo
```

瀏覽器驗收及重新拍圖：

```sh
npx playwright install chromium
npm run test:e2e
npm run screenshots
```

Linux 缺系統依賴時使用 `npx playwright install --with-deps chromium`。不需要私人工作目錄或固定密碼，輸出圖片和來源雜湊在同一 tag 中。
