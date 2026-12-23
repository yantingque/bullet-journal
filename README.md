# 子彈筆記 · Personal Bullet Journal

**2.6.0｜可重現的合成資料展示：任務、專案進度、行事曆、帳務與語音預覽**

使用原生 JavaScript、Node.js 24 與 SQLite 的單人自架應用，以離線修改、版本核對及確認後才寫入的語音預覽，處理跨裝置待辦接續和修改衝突。Whisper／Ollama 是選用整合，基本展示不需要模型、GPU 或 Android SDK。

[固定版本 v2.6.0](https://github.com/yantingque/bullet-journal/tree/v2.6.0) · [技術報告](PORTFOLIO_REPORT.md) · [三分鐘展示](docs/interview-demo.md) · [測試範圍](docs/testing.md) · [安全邊界](SECURITY.md)

> 五張圖片均由本版本的隔離服務與虛構資料產生，沒有個人筆記、帳務、健康、錄音、密碼或私人服務網址。GitHub 提供程式與本機重現方式，不是可直接連線操作的公開網站。

![今日焦點、任務部分進度、日常目標與帳務摘要](docs/screenshots/01-main-dashboard.png)

圖說：同一份展示資料組合出每日任務、接續位置與收支資訊。

## 從固定版本開始

需要 **Node.js 24 以上**及一般瀏覽器。Windows PowerShell、macOS／Linux shell 皆可使用：

```sh
git clone --branch v2.6.0 --depth 1 https://github.com/yantingque/bullet-journal.git
cd bullet-journal
npm ci
npm test
npm run demo
```

終端機會列出本次的本機網址及隨機配對碼。開啟該網址並輸入碼，即可使用填好資料的展示。**沒有固定公開密碼，也不必索取開發者資料庫。**

- `demo` 使用 OS 新暫存目錄、隨機埠與合成資料，不載入正常的 `data/`。
- 每次重新產生配對碼與資料。Ctrl+C 正常停止會清除本次暫存資料；異常斷電可能留下 OS 暫存檔。
- 展示模式關閉模型呼叫與定時提醒，不假造推論結果或向裝置發通知。
- 不會自動開啟麥克風、上傳私人檔案或連接既有筆記服務。

### 建議操作

1. 首頁查看「整理抽屜」2／5 格、40% 與接續位置。
2. 展開「房間整理」，比對子任務部分進度與專案整體完成度。
3. 按右下角麥克風，直接貼入文字即可驗證，不需允許麥克風：

   ```text
   明天整理房間分三天做，抽屜已整理2格共5格，下次從第三格繼續
   ```

4. 按「分類並預覽」，確認前不會新增；可調整進度、日期及父子歸屬。
5. 記帳 → 對帳清單 → 展示銀行，查看提領與費用；完成任務後試用復原。

![語音專案與子任務預覽](docs/screenshots/02-voice-project-preview.png)

圖說：規則先拆出結構化欄位，日期、進度與歸屬可核對後一次提交。

## 功能與工程做法

| 範圍 | 2.6.0 實作 |
| --- | --- |
| 任務／專案 | 開始與截止、優先順序、今日焦點、子任務／筆記總覽、橫向時間軸、部分完成量及接續位置；改期保留進度，完成後可復原。 |
| 語音新增 | 規則解析專案、子任務、日期、數量／百分比；缺總量不猜分母；先預覽，再以同一批次識別碼提交。 |
| 帳務 | 整數分、轉帳、提領、費用連動、退款、預算、固定收支；分帳戶核對、明細搜尋篩選及餘額調整明細。 |
| 行事曆／日常 | 週／月／年、週日開週；固定日期、每週天數／次數目標、生日及達成歷史。 |
| 同步 | 單筆任務／帳務離線佇列、版本核對、去重、衝突雙版本比較；批次預覽失敗保留，須連線重試。 |
| 錄音／AI（選用） | IndexedDB 保存、2 MiB 校驗續傳、Whisper、Ollama 摘要、時間戳播放、詞彙校正候選及待辦轉任務。 |
| 資料保護 | 草稿、完整備份／校驗／預覽還原、裝置撤銷、復原碼及提醒狀態。 |

![專案總覽與部分完成度](docs/screenshots/03-project-progress.png)

圖說：整體完成度按有效子任務比例計算，筆記、封存與刪除不計入。

![對帳、提領及手續費](docs/screenshots/04-finance-reconciliation.png)

圖說：提領 1,000 元加費用 15 元，銀行減 1,015、現金加 1,000，支出只算費用。

## 測試與重新擷取截圖

```sh
npm ci
npm test
npx playwright install chromium
npm run test:e2e
npm run screenshots
```

Linux 缺系統函式庫時，使用 `npx playwright install --with-deps chromium`。

- `npm test`：Node 規則與隔離 HTTP API 測試，不需瀏覽器或模型。
- `npm run test:e2e`：四組 Playwright 套件加五個截圖流程；使用暫存及忽略的工作目錄，不改已提交圖片。
- `npm run screenshots`：產生五張 1440×900 圖片至 `docs/screenshots/`。manifest 記錄圖片及關鍵來源雜湊，供核對使用，不是簽章。
- CI 設定包含 Windows／Ubuntu Node 測試及 Ubuntu Chromium 流程；實際結果請看相同 commit 的 Actions／Checks。

![刻意重現的同步衝突](docs/screenshots/05-sync-conflict-comparison.png)

圖說：以虛構筆記重現另一裝置修改，保留兩端內容，先匯出後再採用版本。

## 正式使用與展示模式分開

`npm run demo` 是暫存示範。保存自己的資料時，另外啟動正常服務：

```powershell
# Windows PowerShell
$env:JOURNAL_SHOW_KEY='1'
npm start
```

```sh
# macOS / Linux
JOURNAL_SHOW_KEY=1 npm start
```

正常服務預設監聽 `127.0.0.1:8776`，資料放在 `data/`。配對碼僅在 `JOURNAL_SHOW_KEY=1` 時輸出。跨裝置使用需自行設定受信任 HTTPS／私人網路，請勿提交自己的資料或設定。

Windows 用 `Open-Desktop.cmd` 開啟完整版，`node desktop.mjs` 開啟小視窗；這是 Chrome／Edge App 模式，不是 Electron。Android 為 Java WebView 加原生通知，容器仍為 2.2.0；本版不附私人簽章或 APK，見 [Android 說明](android/README.md)。

## 模型與平台限制

- 展示和 CI 不需模型；正式環境設定見 [使用說明](docs/user-guide.md)。Python／GPU 環境須另外準備。
- 瀏覽器初步聽寫可能由供應商處理，不宣稱完全本地。
- Whisper auto 模式依音長與 CUDA 可用性嘗試 GPU，門檻尚無效能基準證明。
- SQLite、快取與備份沒有應用層加密。
- Android 約 15 分鐘週期背景同步，提醒受省電與系統排程影響，不是精確鬧鐘或秒級同步。
- 尚無模型準確率、CPU／GPU 基準、覆蓋率及使用者效率數據，詳見技術報告。

## 版本與公開範圍

固定重現請用 `v2.6.0`；主分支之後可能繼續更新。Web／Node 2.6.0 與 Android 容器 2.2.0 分開編號。圖片可用同一版本的腳本與合成資料生成；日期、埠、配對碼及字型像素可能因時間與作業系統不同。

只公開程式、測試、文件與合成展示；不含資料庫、備份、個人帳務／健康／錄音、Cookie、復原碼、模型、私人服務網址、憑證私鑰或 Android keystore。
