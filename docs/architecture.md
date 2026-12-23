# 架構與資料流

## 模組分工

| 模組 | 責任 |
| --- | --- |
| `server.mjs` | API、SQLite、版本檢查、提醒與本地 AI 協調 |
| `device-sessions.mjs` | 隨機裝置權杖、雜湊保存、撤銷與一次性復原碼 |
| `public/event-schedule.mjs`、`capture-category.mjs` | 每週規則、完成日期、六分類及日常驗證 |
| `public/model.mjs` | 日期、週日開週、排序、日常及提醒共享規則 |
| `public/quick-capture-model.mjs` | 拆項、日期／頻率、專案階層與每週排程 |
| `public/quick-capture.mjs` | 六分類、原文／結果預覽與整批提交 |
| `public/sync-engine.mjs`、`sync-center.mjs` | 快取、待傳、跨視窗鎖、重試、衝突比較與副本 |
| `public/drafts.mjs`、`undo.mjs` | 草稿及有限時間的操作復原 |
| `public/finance-model.mjs` | 整數分帳務運算與驗證 |
| `public/recording-store.mjs`、`audio-parts.mjs` | IndexedDB 片段、2 MB 校驗續傳及組裝 |
| `ai-jobs.mjs`、`ai-runtime.mjs` | 持久工作、取消／重試、階段與執行裝置 |
| `transcribe-meeting.py` | 本地 Whisper 與帶時間戳逐字稿 |
| `public/transcript-player.mjs` | 點時間戳跳播核對 |
| `public/meeting-actions.mjs` | 摘要待辦轉任務與來源連結 |
| `public/transcript-diff.mjs`、`glossary.mjs` | 校正差異與共用詞彙 |
| `backups.mjs`、`full-backup.mjs` | 相容 JSON、含錄音完整備份及安全還原 |
| `public/productivity.mjs`、`reminder-plan.mjs` | 回顧、裝置介面、提醒助手與勿擾 |
| `android/` | Java WebView、可信來源橋接、通知列、JobScheduler／AlarmManager |

## 口語到可執行資料

1. 系統／瀏覽器收音累加成文字，停頓或停止不觸發分類。
2. 規則拆項、取消前項，解析日期、週期、父子任務與進度。
3. capture-category.mjs 統一六分類，task/event 共用排程；日常採獨立習慣規則。
4. 使用者核對原文與結果，必要時修改，再確認提交。
5. /api/quick-batch 整批驗證，以 SQLite transaction 保存並用 requestId 去重。
6. 固定任務以 occurrenceDone 保存日期，整組狀態及結束命令分開；提醒、回顧與備份共用此資料。


## 同步與衝突

每筆資料帶版本號。舊版本寫回收到 409，不使用最後寫入直接覆蓋。離線佇列按項目或帳務領域分組，無關項目繼續送，同項後續修改一起保留。支援 Web Locks 的瀏覽器可跨視窗序列化；不支援時只保證同視窗序列化。

狀態依 API 回應、待傳、讀取失敗與儲存錯誤判斷，不只看網路連線圖示。處理衝突前先匯出，再另存本機副本或採用服務端。副本重試沿用識別碼，帳務不自動複製，避免重複入帳。

操作復原只還原該次支援的完成、排程或封存欄位，先核對版本，不覆蓋後來修改的標題／筆記；不是永久操作歷史。

## 錄音與 AI

錄音每秒寫入 IndexedDB。可恢復成功保存的片段，不能補回未錄到或未持久化的部分。上傳以 2 MB 片段與 SHA-256 檢查，重新連線可跳過已接收片段。

Whisper 轉錄與 Ollama 摘要為不同工作。音訊處理位置有百分比，排隊、載入與文字生成用階段／耗時。CPU／GPU 是配置或程序回報，未知時不猜測。中斷工作不假裝完成，可核對後重試。

## 備份與還原

`.journal` 為版本化容器：標頭、JSON manifest 與錄音位元組。包含文字資料、錄音中繼資料、AI 工作及手動備份裝置的草稿。manifest／音檔校驗用於完整性，不是加密或來源簽章。

還原先暫存、驗證並預覽，綁定裝置與 write revision。確認後建立完整安全備份，拒絕在 AI／上傳／發送中開始。還原期間其他 API 暫停，檔案失敗回復原檔，SQLite 使用交易。未完成 AI 工作還原為取消。配對、推播憑證及模型安裝不搬移。

## 提醒邊界

Push accepted 是服務接受，不是手機已顯示或已讀。未查看是 App 內尚未標記。Android 可依已同步資料離線排程，但無法取得未同步變更；勿擾延後提醒，系統省電仍可能延遲。
