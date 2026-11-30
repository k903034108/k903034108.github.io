# 日本雪旅：當日交通地圖

GitHub Pages 正式站從原有「每日行程」開啟這張地圖，使用 Leaflet 和 [OpenStreetMap](https://www.openstreetmap.org/copyright) 底圖。不需要金鑰或帳單；原本的線形、示意虛線、KML 和 Google 地圖外部連結均可使用。正式站沿用原本的 Firebase 登入與同步，不會另外改規則或寫入既有行程。

## 本機測試

從 Git 倉庫目錄執行：

```powershell
node .\tohoku-2026\route-preview\serve-preview.cjs
```

在同一台電腦開啟 <http://127.0.0.1:8765/trip.html?view=itinerary>。點開任一日的行程，再按時間表上方的「顯示全天地圖」。第一次請在地圖區輸入 [Google Maps Demo Key](https://mapsplatform.google.com/maps-demo-key/)，按「啟用測試地圖」；這次頁面開啟內，切換日期或收合地圖不用再輸入。沒有金鑰也可展開停靠點清單。回到 PowerShell 按 Ctrl+C 停止。

原本的 [獨立地圖測試頁](http://127.0.0.1:8765/route-preview/) 仍可開啟。Demo Key 輸入和 Google 步行 API 只在本機測試環境啟用，不會用於正式站。

- 預覽用 Firebase 的唯讀監聽接收已經同步、可公開讀取的行程。正式站儲存之後，這個本機預覽在連線時會更新目前日期的停靠點和路線；新增、改期、隱藏也會重新計算。預覽本身沒有編輯或儲存權限，未上傳的離線編輯不會出現在其他裝置。
- 無線形但能確認兩端位置的路段先用灰色直線示意；航班用紫色虛線連起訖機場，不是航跡。步行線形若從 Google 取得，會取代灰色虛線。只有一端、起終點相同或含私人地點的路段不硬畫線。
- 餐廳、景點和購物如果有相鄰、可定位的公開停靠點，也會用「停靠順序」虛線串起。它不是交通路線，不會覆蓋已配對的路徑，也不跨越私人、住宿或尚無定位的地點。
- Google 金鑰不存入任何檔案或瀏覽器儲存空間。補座標只留在這次頁面的記憶體，接受緯度、經度或含明確地標座標的完整 Google 地圖網址。
- 地點使用已核對的官網座標或附帶明確座標的 Google 地圖地標；不在背景爬取任意網址，不以網頁標題或地圖視窗中心猜座標。沒有座標的停靠點仍保留在清單。
- 已核對的鐵路用國土交通省 [N02 2025 鐵道資料](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html) 裁切、簡化，依 CC BY 4.0 規範標示。請提供起訖站，例如「田澤湖站 → 仙台站」，或在導航欄提供起訖站。列為新幹線但起訖或服務無法確認的項目不會畫推測線。
- 逐日核對 12/19–1/6 現有行程後，補上仙台機場、山形／天童、秋田／角館和仙台／松島的鐵路缺線。12/27 田澤湖環湖巴士依 [羽後交通冬季站序](https://ugokotsu.co.jp/wp-content/jikoku/latest/tazawa2026.pdf) 沿 N07 巴士線形繪製三段參考路徑；沒有公開線形的高速巴士保留業者入口，不以直線代替。
- 仙台「城跡到水族館」的導航連結若只標上車點，地圖依行程備註已寫明的站序顯示東西線、仙石線和站間轉乘步行。備註只在本機解析，不傳給 Google。未指定的水族館接駁方式不會自動推定。
- 12/29 仙台觀光巴士按 [Loople 官方站序](https://loople-sendai.jp/en/about/) 繪製仙台站前、瑞鳳殿前、仙台城跡兩段，線形裁切自 [OpenStreetMap 路線 20391803](https://www.openstreetmap.org/relation/20391803)，資料為 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。
- 同一車站的鐵路、巴士或步行線有小段端點落差時，使用灰色「同站轉乘示意」銜接，不把它當成站內導航。樹冰高原站在兩段官方纜車間的轉乘也以灰色標示。
- 已核對公開步行路徑的項目先用本機線形，不用等 Google 查詢。若項目未指定步行但官方有這條步行選項（如仙台城跡到地鐵站、水族館到中野榮站），就標成「官方步行選項」。
- 藏王巴士 Z90 上山、C2 下山依 [業者公布的停靠站](https://api.gtfs-data.jp/v2/organizations/yamakobus/feeds/YAMAKOBUS/files/feed.zip) 和 [日本國土交通省 N07 2022 巴士道路線形](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N07-2022.html) 重建，使用橘色虛線表示參考路徑，而非現行道路或即時車輛路線保證。業者時刻及路線連結照常保留。
- 本機 Demo Key 模式可以查詢已知兩端的步行路線，不會保存或匯出 Google 回傳的線形。正式站沒有這個 API：使用已有的開放線形，或顯示示意虛線與外部導航連結。

若工作區有開發測試檔，執行 `node --test tohoku-2026/route-preview/*.test.mjs` 驗證路線模型。
