# Fitlog — 我的增肌日記 v0.1.4

個人使用的 PWA，手機可拍照、讀營養標示、文字辨識、手動記錄。預設 2300 kcal / 120 g 蛋白質，可修改。雲端部署後不用家中電腦常開。

## Cloudflare Dashboard 部署
1. 登入 Cloudflare Dashboard → Workers & Pages → Create application，連接 GitHub 的 Vmylife/Fit。
2. 部署命令使用 `npx wrangler deploy`，根目錄為 repository root。
3. 在 Worker Settings → Variables and Secrets 設定兩個 Secret：`GEMINI_API_KEY`（Google AI Studio 金鑰）與 `APP_TOKEN`（自行設定至少 32 字元的隨機通行密碼）。不要把金鑰放進 GitHub。
4. iPhone Safari 開啟 HTTPS 部署網址 → App 設定 → 輸入 APP_TOKEN → 儲存並檢查連線。Safari 分享 → 加入主畫面。

也可使用 Node.js LTS：`npm install`、`npx wrangler login`、`npm run deploy`、`npx wrangler secret put GEMINI_API_KEY`、`npx wrangler secret put APP_TOKEN`。

## 雲端背景辨識（v0.1.3）
Cloudflare Durable Objects SQLite + alarm 自動由 Wrangler 部署設定建立，不須額外 D1 或 Queue。上傳收到 202 後可離開 App；任務由雲端執行，重新開啟 App 時同步。上傳途中不可關閉。待確認結果與失敗紀錄保留七天；成功後立即清除暫存照片；失敗的原始資料最長保留七天供手動重試，移除任務則立即清除。確認後營養紀錄仍儲存在本機，D1 仍為可選。免費額度、部署權限及服務狀態可能影響執行。中斷任務可由雲端重試一次，可能消耗額外 API 額度。

## 可選：D1 雲端備份與跨裝置同步
初版預設本機儲存，不需要 D1 也能使用 AI。若要雲端同步：
1. `npx wrangler d1 create fitlog`
2. 將輸出的 D1 binding 加進 `wrangler.jsonc`，binding 必須為 `DB`。
3. `npx wrangler d1 execute fitlog --remote --file=schema.sql`
4. `npm run deploy`。在 App 設定確認雲端資料庫已設定，點「上傳本機紀錄」或「下載雲端紀錄」。初版為手動同步；有版本衝突會拒絕寫入，先備份再下載。只適用一位使用者。

## 注意
- Gemini 4 Hydrogen、3.8 Flash、3.5 Flash Lite 為暫定模型 ID，以帳號真正可用的模型為準；可修改 wrangler.jsonc 的變數。照片與文字走主力模型，只有營養標示優先走 Lite；部分暫時錯誤或額度不足會切換備用模型。
- AI API 尚未以真實金鑰測試。食物照片估算不是實際秤重，請檢查份量，未知數值不計入總和且標記 *。
- Google 免費方案可能使用輸入改善服務，不要上傳公司資料或身分資訊；照片暫存於私有雲端任務，成功後清除，失敗時保留至重試成功、移除或七天到期。App 通行密碼在本機儲存，用於保護後端。
- 瀏覽器清除網站資料可能丟失本機紀錄；請定期匯出 JSON 或同步 D1。離線時可手動新增，AI 需要網路。
- v0.1 尚未加入 AI 下一餐建議、健身訓練日誌、條碼、提醒、自動同步。

官方文件：https://developers.cloudflare.com/workers/ 、https://developers.cloudflare.com/workers/configuration/secrets/ 、https://ai.google.dev/gemini-api/docs

## v0.1.4
常見茶葉蛋文字數量直接使用內建估算（每顆 75 kcal / 6.5g 蛋白質），其餘餐點維持 Hydrogen → 3.8 Flash → 3.6 Flash，營養標示優先 Lite。首個模型遇到 503 可短暫退避重試一次（長 Retry-After 則切換備用模型）；新失敗任務可直接從雲端重試，舊任務已清除的原始資料不能恢復。重試可能耗用額外 Gemini 額度。
