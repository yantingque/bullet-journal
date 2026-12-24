# 測試與可重現範圍 · 2.9.0

固定來源請 checkout v2.9.0。Node.js 24，執行 npm ci、npm test；基本測試不需要模型、GPU、Android SDK 或固定密碼。所有寫入使用新隨機埠與隔離資料。

## Node 測試

- journal.test.mjs：授權、版本、焦點、日常、通知去重、垃圾桶、重啟保存及安裝資源。
- product.test.mjs：口語日期／取消／頻率、原子批次、撤銷、復原、錄音分段與完整備份。
- release.test.mjs：專案進度、數量、接續、費用、對帳及隔離展示啟動。
- spoken-text.test.mjs：17 句文字分類，包含固定課程、會議、購物、日常、子任務與取消。

本次公開來源執行結果為 32 個通過、0 個失敗。這是測試計數，不是覆蓋率、使用者效率或 ASR 準確率。

## 瀏覽器測試

```sh
npx playwright install chromium
npm run test:e2e
```

Linux 缺系統依賴時用 npx playwright install --with-deps chromium。五組套件：

| 套件 | 實際檢查 |
| --- | --- |
| journal-six-categories-check.mjs | 六分類、日常四頻率、切換保留欄位、逐次完成及復原、下一次保留、整組結束、舊通知指令、回應遺失去重、離線、備份及健康 CRUD。 |
| journal-voice-work-check.mjs | 語音專案／子任務、中文數字、接續、缺總量、日期繼承、草稿、父專案防呆與批次重試。 |
| journal-task-progress-check.mjs | 數量／百分比、完成復原、改期、草稿、離線重送、版本與備份。 |
| journal-finance-ledger-check.mjs | 現金目的帳戶、轉帳／提領費用、連動修改、核對、篩選、餘額差及版本／回應遺失。 |
| journal-sync-center-check.mjs | 保留本機修改、雙版本比較、匯出、另存／採用、連線、損壞佇列與儲存失敗。 |

最後另外啟動隔離展示，驗證五個截圖流程及實際 HTTP 409 衝突。test:e2e 的圖片寫入新暫存目錄，不修改已提交圖片；工作目錄在 .gitignore 中。

## 截圖與來源

npm run screenshots 才更新 docs/screenshots/ 的五張 1440×900 圖。資料僅由 scripts/demo-fixtures.mjs 建立，不讀正常 data。manifest 記錄來源與圖片 SHA-256，這是完整性核對，不是簽章。日期、隨機埠及字型會隨環境改變，不保證逐像素相同。

圖片為首頁、原文／分類預覽、固定任務日曆、帳務對帳及刻意重現的衝突比較；不含登入畫面或配對碼。

## CI 與乾淨重現

.github/workflows/ci.yml 在 Windows／Ubuntu 執行 Node 測試，Ubuntu 安裝 Chromium 執行五組瀏覽器及截圖流程。是否成功以同一提交的 Actions 為準。從 tag 乾淨 clone 後執行 npm ci、npm test、npm run test:e2e，可確認沒有依賴開發者工作區。

`main` 的後續開機啟動修正在 Windows CI 另執行：

```powershell
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File scripts/test-startup.ps1
```

以注入的視窗探測及啟動動作驗證已有視窗略過、無視窗啟動一次、延遲還原與跨程序 Mutex 排他；同時編譯並執行原生視窗偵測。測試不開啟真實瀏覽器、不讀私人筆記、不修改開機捷徑。這不能代替 Windows 重新登入或開機時序的實機驗證。固定標籤 `v2.9.0` 不含此後續修正。

## 邊界

本次未重建 Android、未驗證真機通知／背景收音、未量測 CPU／GPU、CER／WER 或模型圖片準確度。健康測試使用合成數值；沒有讀個人健康照片。基本展示關閉模型與定時通知。混合分類語句仍需人工核對，整組規則沒有單次改期。
