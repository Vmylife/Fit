# Fitlog — 我的增肌日記 v0.1.8

個人使用的 PWA，手機可拍照、讀營養標示、文字辨識、手動記錄。預設 2300 kcal / 120 g 蛋白質，可修改。雲端部署後不用家中電腦常開。

## Cloudflare Dashboard 部署
1. 登入 Cloudflare Dashboard → Workers & Pages → Create application，連接 GitHub 的 Vmylife/Fit。
2. 部署命令使用 `npx wrangler deploy`，根目錄為 repository root。
3. 在 Worker Settings → Variables and Secrets 設定兩個 Secret：`GEMINI_API_KEY`（Google AI Studio 金鑰）與 `APP_TOKEN`（自行設定至少 32 字元的隨機通行密碼）。不要把金鑰放進 GitHub。
4. iPhone Safari 開啟 HTTPS 部署網址 → App 設定 → 輸入 APP_TOKEN → 儲存並檢查連線。Safari 分享 → 加入主畫面。

也可使用 Node.js LTS：`npm install`、`npx wrangler login`、`npm run deploy`、`npx wrangler secret put GEMINI_API_KEY`、`npx wrangler secret put APP_TOKEN`。

## 雲端背景辨識（v0.1.3）
Cloudflare Durable Objects SQLite + alarm 自動由 Wrangler 部署設定建立，不須額外 D1 或 Queue。上傳收到 202 後可離開 App；任務由雲端執行，重新開啟 App 時同步。上傳途中不可關閉。待確認結果與失敗紀錄保留七天；成功後立即清除暫存照片；失敗的原始資料最長保留七天供手動重試，移除任務則立即清除。確認後營養紀錄透過自動同步保存至同一 Durable Object；已成功保存才清除對應 AI 任務。免費額度、部署權限及服務狀態可能影響執行。中斷任務可由雲端重試一次，可能消耗額外 API 額度。

## v0.1.5 自動雲端同步
沿用既有 AI_JOBS Durable Object 的 SQLite 儲存，不需要額外 D1 或設定。首次開啟時自動遷移舊版 localStorage 資料，以單筆記錄和個別目標合併，舊資料不覆蓋已存在的雲端記錄或刪除標記。新手機輸入同一 APP_TOKEN 即可取得雲端資料；首次同步前請保留舊裝置。離線變更會持久化於本機待送佇列，恢復連線後補送。不同記錄各自合併，同一筆記錄以最後成功同步的修改為準。同步完成前勿清除本機網站資料；保留 JSON 備份功能。已知限制：同一日體態為一筆記錄，兩台裝置同時改同一筆可能最後寫入覆蓋先前變更；同一瀏覽器多分頁同時編輯亦可能競爭。舊 D1 手動 API 保留但新版介面不使用。

## 注意
- Gemini 4 Hydrogen、3.8 Flash、3.5 Flash Lite 為暫定模型 ID，以帳號真正可用的模型為準；可修改 wrangler.jsonc 的變數。照片與文字走主力模型，只有營養標示優先走 Lite；部分暫時錯誤或額度不足會切換備用模型。
- AI API 尚未以真實金鑰測試。食物照片估算不是實際秤重，請檢查份量，未知數值不計入總和且標記 *。
- Google 免費方案可能使用輸入改善服務，不要上傳公司資料或身分資訊；照片暫存於私有雲端任務，成功後清除，失敗時保留至重試成功、移除或七天到期。App 通行密碼在本機儲存，用於保護後端。
- 瀏覽器清除網站資料可能丟失尚未同步的紀錄；請確認已同步並定期匯出 JSON。離線時可手動新增，AI 需要網路。
- v0.1 尚未加入健身訓練日誌、條碼、提醒。

官方文件：https://developers.cloudflare.com/workers/ 、https://developers.cloudflare.com/workers/configuration/secrets/ 、https://ai.google.dev/gemini-api/docs

## v0.1.4
常見茶葉蛋文字數量直接使用內建估算（每顆 75 kcal / 6.5g 蛋白質），其餘餐點維持 Hydrogen → 3.8 Flash → 3.6 Flash，營養標示優先 Lite。首個模型遇到 503 可短暫退避重試一次（長 Retry-After 則切換備用模型）；新失敗任務可直接從雲端重試，舊任務已清除的原始資料不能恢復。重試可能耗用額外 Gemini 額度。

## v0.1.6 剩食扣除
每筆飲食紀錄可拍剩食，雲端高階 AI 依原本食物清單與份量推估剩餘百分比；餐前照片未保存，不做兩張影像比對。確認可修改比例；程式按原始營養數值換算，未知保留未知，完全未吃則為零。重拍以原始完整餐點為基準，不累加扣除。更新原餐而非新增負值，雲端同步成功才清除任務；若同步時原餐已修改或刪除，拒絕舊調整並提示重新拍攝。照片保留規則同原有背景辨識。僅估算，油脂、醬汁等不一定按重量均勻分布。

## v0.1.7 AI 推薦下一餐
首頁可選餐別、外食／超商／自煮／不限及補充偏好。依當日已確認紀錄、七項營養目標與未知標記產生三個互為替代的餐點方案，顯示食物份量、估算營養及食用後的當日合計。使用高階模型及既有雲端背景任務；推薦不計入飲食紀錄，保留七天。紀錄或目標變動時，查看舊推薦會顯示過時提醒。沒有即時菜單、庫存或精確營養保證；總糖及鈉不作為應補足目標。

## v0.1.8 品牌營養查證
高階 AI 辨識品名、容量及份量；營養標示優先照標示，不搜尋覆蓋。內建 2026-12-10 核對的台灣星巴克冰蜜柚紅茶、冰那堤、冰美式咖啡（中／大／特大杯）官方熱量及糖；只匹配標準完整單杯，不處理已知客製化，未公布營養留空。其他已辨識品牌品項使用 Gemini 2.5 Flash-Lite Google Search（現行免費方案有搜尋額度，帳號限制為準）查詢，只呈現帶 grounding support 的搜尋來源及查證建議，需人工核對，不自動覆蓋估算或宣稱官方。無引用、錯誤或逾時保留估算。搜尋結果與確認記錄同步；舊記錄不自動改寫。此版未增加收費設定，仍受免費服務限制。Google 搜尋僅傳商品名稱及份量，不傳照片或整日紀錄。
