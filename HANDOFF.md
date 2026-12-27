# T-MINUS 發布與搬遷交接

正式入口為 [t-minus.youown.app](https://t-minus.youown.app/)。原始碼在 [vasement-stack/t-minus](https://github.com/vasement-stack/t-minus)。正式分支為 `main`，開發分支為 `redesign/v7`。這次只發布網頁版，尚未切換 Cloudflare 或提交商店。

## 一、接手先確認

- 首頁按「準備發射」使用目前火箭進入生存挑戰。點火箭或「選擇火箭」可預覽九艘火箭。按「立即出戰」才保存新選擇，預覽未解鎖機型不會變更存檔。星球首勝依序解鎖火箭，火箭 ID 0 至 8 不能重排。舊版已有的研發成果和通關分數由 `src/survival.js` 的 `fleetLevel` 接續。
- `src/App.js` 管理畫面、任務、存檔與結算。生存護盾由 `src/index.css` 的 `.shield-aura` 畫出柔光，碰撞消耗由 `src/survival.js` 處理。護盾上限一層，破盾後冷卻 10 秒，選取後下一波不再提供護盾。已移除模擬廣告與獎勵。既有道具保留，仍能用遊戲資金購買。
- `src/Expedition.js`、`src/MarsField.js`、`src/MoonBase.js` 管理互動任務。新增任務時同步檢查名稱對應和測試。發布前確認 `TEST.on` 關閉。
- 保持 Create React App 純靜態架構。圖片 WebP、音訊 M4A，路徑以 `/assets/` 開頭。音樂等玩家互動才載入。首頁冷載入上限 10 MB，單檔上限 20 MB。不要加入主機專屬 API、付費服務、新 Firebase 功能或升級 Blaze。

### 建置與驗收

在專案根目錄依序執行，開發機本次使用 Node 24。建置命令使用 POSIX 環境變數語法。

```sh
npm ci
CI=true npm test -- --runInBand
npm run build
```

只發布 `build/` 的內容，根目錄要能直接讀到 `index.html`。用 HTTP 或 HTTPS 測試，直接雙擊 HTML 會讓根路徑指錯位置。保留通過驗收的 ZIP、提交 SHA 及 DNS 設定供回復。不要把測試存檔、簽章金鑰或憑證放進公開目錄。

## 二、Cloudflare Pages 搬遷順序

1. 先記下現行正式站的 DNS 記錄、代理模式、TTL、憑證與部署版本。用 [Pages 建置設定](https://developers.cloudflare.com/pages/configuration/build-configuration/) 連到正式分支，命令為 `npm run build`，輸出目錄為 `build`。也可直接部署已驗證的靜態檔。不要同時開兩套正式發布流程。
2. 先以臨時網址驗證，不要先關舊站。確認 JS、CSS、WebP、M4A 都回傳正確內容，缺檔時要檢查是否錯拿 HTML。檢查音樂首次觸控播放、勝利音效、冷載入、直向全螢幕、離開後回到遊戲及排行榜斷線狀態。
3. **保留完整來源 `https://t-minus.youown.app`**。在 Pages 先加入[自訂網域](https://developers.cloudflare.com/pages/configuration/custom-domains/)，依控制台指示切換 DNS，確認 HTTPS 生效、沒有重導迴圈。不要讓正式玩家轉去 pages.dev。若更名也要改 `public/index.html` 的 canonical 和 Open Graph URL。
4. 參考 [Pages 快取說明](https://developers.cloudflare.com/pages/configuration/serving-pages/)。HTML 應可重新驗證。含雜湊的 JS/CSS 可長快取，固定檔名的素材更新時要換名或清快取。不要全站套永久快取。若設定 CSP，保留既有 Firestore 連線及遊戲使用的行內樣式。
5. 用**切換前有進度的同一支手機、同一瀏覽器**開正式網址，確認火箭、道具、最佳時間與資金，完成一局後重新整理。另用全新瀏覽器確認初始狀態。確認兩邊都正常後才停舊站與舊的自動部署。出錯時恢復原 DNS 或上一版靜態部署，先保留玩家資料，勿要求玩家清除網站資料。

### 存檔與排行

| 位置 | 資料與注意事項 |
| --- | --- |
| `tminus_save_v1` | JSON，保留 funds、maxRocket、rocketId、launches、rocketUses、planetProgress、inventory、survival、savedAt 和未知欄位。舊檔可能缺 survival。 |
| `tminus_player_name` | 玩家暱稱，直接以字串保存。 |
| `tminus_ad` | 已停用。舊資料原樣保留，不讀、不寫、不清除。 |
| `src/firebase.js` | 瀏覽器直接連既有 Firestore。生存與星球排行使用 survival_scores、mission_scores 及 cache。預覽和正式站共用排行。測試請攔截寫入，不要把模擬成績送到正式榜。 |

[localStorage 依來源隔離](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)。換協定、主機、連接埠、瀏覽器或 App 容器都可能讀不到舊資料。排行榜無法還原完整進度。若必須更換來源，先在舊站提供使用者主動匯出，再由新站驗證版本和欄位、預覽衝突、先備份後匯入。**這些轉移工具目前尚未實作**。勿以清空舊存檔解決格式差異。

## 三、商店版共同工作

- 目前交付物只有網頁。先決定原生容器與存檔轉移方案。建議把已驗證的靜態檔隨 App 封裝，以可服務根路徑的本機來源載入。實測無網路能玩核心關卡，排行榜不可用時清楚提示。正式版更新須保持容器來源與資料目錄穩定。
- 測試瀏海、安全區、Android 返回鍵、系統手勢、音訊中斷、前後台暫停、低階裝置、60/120 Hz、無障礙文字與縮放。驗證更新安裝後進度不會消失。若容器限制跨來源請求，先確認既有排行榜與來源限制相容。
- **先處理隱私與公開暱稱**。提供公開隱私政策、遊戲內入口與支援聯絡方式。玩家主動上傳時會送出暱稱、分數、火箭 ID、時間戳，另有生存秒數與波次或星球 ID 與完成百分比。說明公開範圍、用途、保留期限、刪除與申訴管道。查核實際網路紀錄與打包套件，不能因為無廣告就宣稱沒有蒐集資料。
- 任意暱稱會公開顯示。送審前評估改用預設代號，或依適用規定完成內容過濾、檢舉、封鎖、處理時限與聯絡機制。參考 [Apple 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content) 和 [Google Play 使用者生成內容](https://support.google.com/googleplay/android-developer/answer/9876937)。
- 確認名稱、圖示、字型、音樂、音效與圖片的商用授權，保留來源。準備實機截圖、分級、支援網址、審查操作說明。現在沒有廣告、真金付費或帳號登入。將來若加入數位商品或建立帳號，先重查商店付款與帳號刪除規定。

### Apple App Store

- 確定開發者帳號及所有權、Bundle ID、簽章和 App Store Connect 權限。使用 TestFlight 測試。送件前確認 [Xcode 與 SDK 最新要求](https://developer.apple.com/support/upcoming-requirements/)。
- 對照 [審查指南 4.2、5.1](https://developer.apple.com/app-store/review/guidelines/)，避免只用 WebView 顯示遠端網站。提供完整可玩的內容與裝置體驗，在審查備註寫出如何進入生存、探索、解鎖與上傳成績。
- 依實際資料流填寫 [App 隱私揭露](https://developer.apple.com/app-store/app-privacy-details/)，盤點原生 SDK 的隱私清單、必要理由 API、追蹤行為及出口合規問項。若涉及跨 App 追蹤，先處理適用的同意要求。

### Google Play

- 確定開發者帳號驗證、套件名稱、版本碼、Play App Signing 和上傳金鑰備份。準備簽署的 [Android App Bundle](https://developer.android.com/guide/app-bundle)，送件前檢查[目標 API 要求](https://developer.android.com/google/play/requirements/target-sdk)。
- 先走內部測試。2023 年 11 月 13 日後建立且適用規定的個人帳號，依[封閉測試要求](https://support.google.com/googleplay/android-developer/answer/14151465)，至少 12 名測試者連續加入 14 天後才可申請正式發布權限。排程以帳號控制台為準。
- 依實際資料流填寫[資料安全表](https://support.google.com/googleplay/android-developer/answer/10787469)、[隱私政策](https://support.google.com/googleplay/android-developer/answer/10144311)、目標對象、內容分級、廣告及存取聲明。依[功能與體驗要求](https://support.google.com/googleplay/android-developer/answer/9898783)驗證啟動與穩定性。若選擇以兒童為對象，另行檢查家庭政策與公開暱稱風險。

送審規則會更新。以上為工程交接清單，提交當天以各平台公告及帳號控制台為準。
