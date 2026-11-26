# 3D Planner（digital-twin-ui）

場域規劃前端：在地圖上框選範圍、於 3D 場景放置基站／障礙物／RIS／終端，再呼叫後端做訊號模擬與結果顯示。

交接請先讀這兩份：

| 文件 | 內容 |
|---|---|
| [README-安裝.md](README-安裝.md) | 從空電腦安裝 Node.js、Angular，並啟動前端 |
| [README-架構.md](README-架構.md) | 目錄與各檔案在做什麼 |

技術棧：Angular 17、BabylonJS 7、Leaflet、Angular Material。狀態不用 NgRx，用 service 裡的 `BehaviorSubject` / Signal。
