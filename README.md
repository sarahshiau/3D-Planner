# 3D Planner（digital-twin-ui）

場域規劃前端：在地圖上框選範圍、於 3D 場景放置基站／障礙物／RIS／終端，再呼叫後端做訊號模擬與結果顯示。

交接文件與測試指引

| 文件 | 內容 |
|---|---|
| [README-安裝.md](README-安裝.md) | 從空電腦安裝 Node.js、Angular，並啟動前端 |
| [README-架構.md](README-架構.md) | 目錄與各檔案在做什麼 |
| [瀏覽器回歸測試與需求追蹤矩陣](docs/handover/browser-regression-ci.md) | PR 與預設分支測試分組、重現指令及報告下載 |

技術棧：Angular 17、BabylonJS 7、Leaflet、Angular Material。狀態不用 NgRx，用 service 裡的 `BehaviorSubject` / Signal。
