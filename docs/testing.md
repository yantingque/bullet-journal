# 測試與可重現範圍 · 2.6.0

固定原始碼請 checkout `v2.6.0`。Node.js 24，執行 `npm ci`、`npm test`；不需要模型、GPU 或 Android SDK。測試使用隨機埠、新配對碼與隔離資料目錄。

## Node 測試

- `journal.test.mjs`：授權、任務版本、焦點、日常、通知去重、垃圾桶、重啟保存及安裝資源。
- `product.test.mjs`：語音日期／取消／頻率、原子批次、撤銷、復原、錄音分段及完整備份校驗／還原。
- `release.test.mjs`：2.6 進度、三日專案／子任務、中文數字、接續、費用與分帳戶核對，以及合成展示啟動。

整理版本時，本機 `npm test` 為 15 個通過、0 個失敗。計數包含子測試及檔案級測試，不是覆蓋率。

## 瀏覽器測試

先 `npx playwright install chromium`（Linux 系統依賴用 `--with-deps`），再 `npm run test:e2e`。

四組套件在 `tests/e2e/`：語音專案預覽、任務進度與復原、帳務費用與對帳、離線同步與衝突。最後執行五個截圖流程。Playwright 依賴鎖定，不需要私人瀏覽器路徑；`PORTFOLIO_CHROME` 僅為選用覆寫。

涵蓋缺總量、父專案取消勾選、日期繼承與覆寫、草稿恢復、回覆遺失重試、分帳戶核對、備份欄位及不同寬度。這些不是 ASR、模型準確率或壓力測試。

## CI

`.github/workflows/ci.yml`：Windows／Ubuntu 跑 Node 測試，Ubuntu 安裝 Chromium 跑瀏覽器套件。實際成敗以相同 commit 的 Actions 結果為準。

## 截圖

`npm run screenshots` 在新暫存服務生成五張 1440×900 圖片。資料由 `scripts/demo-fixtures.mjs` 建立，不讀正常 `data/`；圖片及關鍵來源雜湊記在 manifest。圖像代表程式流程，不代表公開線上 Demo 或真實 AI 推論結果。

## 未涵蓋

本次未重建 Android／驗證真機背景通知，未量測模型 GPU、CER／WER；沒有覆蓋率或長期負載數字。Python 模型環境與 Android SDK 須另外設定。
