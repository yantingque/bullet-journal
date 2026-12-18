# 子彈筆記 · Personal Bullet Journal

**2.2.0｜個人自架、手機與電腦同步的筆記、任務與本地 AI 工作台**

將「快速捕捉 → 安排時間 → 執行 → 回顧」串成同一套流程。用口語批次建立專案與子任務，將會議逐字稿轉成可追溯的待辦，在手機、電腦及 Windows 小視窗查看同一份資料。

這是單人自架工具與面試作品集，不是多人 SaaS。基本功能不需要 AI；Ollama 與 Whisper 為選用服務。

![2.2.0 桌面首頁：焦點、行程、任務與自訂區塊](docs/images/dashboard.png)

> 所有展示畫面使用隔離資料庫與自製內容，不含實際使用者的筆記、帳務、健康資料或錄音。

## 功能與流程

| 功能 | 實作內容 |
| --- | --- |
| 語音快速新增 | 口語／貼上 → 共用詞彙校正 → 規則解析 → 本地 AI 修飾（選用）→ 精簡預覽 → 勾選提交；最多 30 項，可混合專案、子任務、事件、筆記、日常及生日。 |
| 任務與專案 | 開始／截止、優先順序、今日焦點、子任務與筆記總覽、橫向時間軸；完成、改期及封存可復原。 |
| 行事曆與日常 | 週／月／年視圖，週日開週；固定排程、每週目標、生日及達成紀錄。 |
| 記帳 | 帳戶、收支、轉帳、退款、預算、固定收支、代繳費用；整數分運算與版本核對。 |
| 會議與上課 | 錄音 → 分段保存／續傳 → Whisper 逐字稿 → 點時間跳播 → AI 摘要 → 勾選待辦轉任務並回連來源。 |
| 詞彙與回顧 | 共用詞彙、逐字稿校正比對、每日／每週回顧與接續安排。 |
| 同步與資料保護 | 離線快取及待傳佇列、衝突比較／另存副本、草稿、完整備份校驗與預覽還原。 |
| 提醒與裝置 | 權限／失敗原因、勿擾、稍後提醒、未查看清單；獨立裝置撤銷、復原碼及 Android 通知列卡片。 |
| 介面 | A 版暖紙色、深淺模式、手機底部導覽、自訂首頁、全站搜尋與桌面小視窗。 |

<table><tr><td width="50%"><img src="docs/images/quick-capture-mobile.png" alt="手機快速新增精簡預覽"></td><td width="50%"><img src="docs/images/meeting-mobile.png" alt="工作進度摘要與範本"></td></tr></table>

## 在本機執行

需要 **Node.js 24 以上**及瀏覽器。不需 AI 模型即可試用基本功能。

```sh
git clone https://github.com/yantingque/bullet-journal.git
cd bullet-journal
npm ci
npm test
```

Windows 雙擊 `Start-Journal.cmd`，或在 PowerShell 執行：

```powershell
$env:JOURNAL_SHOW_KEY='1'
npm start
```

macOS／Linux：

```sh
JOURNAL_SHOW_KEY=1 npm start
```

在 [localhost:8776](http://localhost:8776) 輸入啟動時產生的配對碼。資料自動建立於 `data/`，不在此庫中。Windows 的 `Open-Journal.vbs` 開啟完整版，`Open-Desktop.cmd` 開啟小視窗。手機需連到同一服務的受信任 HTTPS 來源。

Android 原始碼及建置方式見 [android/](android/README.md)。公開庫不附個人 APK 或簽章金鑰；自行建置後可安裝。網頁下載入口需要先放入自行建置的 `public/downloads/journal-android.apk`。

## 架構

```mermaid
flowchart LR
  UI[手機 PWA／Android WebView／桌面] --> Sync[快取、草稿、待傳與版本核對]
  Sync --> API[Node.js 24 HTTP API]
  API --> DB[(SQLite)]
  UI --> Local[(IndexedDB 錄音片段)]
  Local --> Upload[分段校驗續傳]
  Upload --> API
  API --> Audio[本機音檔]
  API --> Jobs[持久 AI 工作]
  Jobs --> Whisper[Python／faster-whisper]
  Jobs --> Ollama[本機 Ollama]
  API --> Backup[完整備份與還原]
  API --> Notice[Web Push／Android 排程]
```

- 原生 JavaScript ES modules、CSS、Service Worker，前後端共享規則。
- SQLite 樂觀版本核對、交易與操作識別碼，避免舊寫入覆蓋及重送重複新增。
- AI 只有可靠來源時才顯示百分比；Ollama CPU／GPU 取自模型配置，不是即時使用率。

詳細分工見[架構與資料流](docs/architecture.md)。

## 驗證與限制

`npm test` 使用暫存資料庫與隨機配對碼，驗證規則、API、資料版本、批次冪等／回滾、獨立裝置、復原碼、分段錄音與跨服務完整還原，不使用開發者的私人資料或模型。CI 在 Windows 與 Ubuntu 的 Node.js 24 執行。

2.2.0 開發驗收另包含 240 組桌面／手機寬度與明暗模式檢查、本地模型文字整理，以及 Android 編譯／單元測試／lint。這些不是所有手機的鎖屏、省電或送達保證，詳見[測試說明](docs/testing.md)。

初步語音辨識可能使用系統供應商服務；本地 AI 修飾不等於重新訓練 ASR。請核對預覽。Android 提醒與背景同步受系統排程限制；服務關閉時裝置無法取得新同步內容。

公開的是程式、測試與合成畫面。資料庫、錄音、私人備份、配對碼、權杖、模型、服務網址與金鑰均排除，實際保護範圍見[資料與安全邊界](SECURITY.md)。

[操作手冊](docs/user-guide.md) · [面試展示](docs/interview-demo.md) · [更新紀錄](CHANGELOG.md)
