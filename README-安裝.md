# 讓前端跑起來

從一台還沒裝過程式環境的電腦開始，做到瀏覽器打開這個專案。

## 1. 安裝 Node.js

Node.js 會一併裝好 npm，後面用它來下載套件。

1. 打開 [https://nodejs.org/](https://nodejs.org/)，下載 **Node.js 22** 的安裝檔。
   - Windows：Windows Installer（`.msi`）
   - macOS：macOS Installer（`.pkg`）
2. 執行安裝檔，選項維持預設，一路下一步到完成。
3. **關掉並重新打開**終端機（Windows 用 PowerShell 或命令提示字元）。
4. 輸入下面兩行，確認有出版本號：

```bash
node -v
npm -v
```

`node -v` 出現 `v22` 開頭即可。

Linux 可用發行版的套件安裝 Node.js 22，裝完同樣用上面兩行確認。

## 2. 安裝 Angular

這個專案使用 Angular 17。在終端機輸入：

```bash
npm install -g @angular/cli@17
```

完成後輸入：

```bash
ng version
```

看得到 Angular CLI 17 即可。

Windows 若出現權限不足，關閉終端機，改以系統管理員身分開啟 PowerShell，再執行一次上面的安裝指令。

## 3. 放入專案

把收到的專案資料夾放到電腦上，例如：

- Windows：`C:\work\3D-planner`
- macOS / Linux：`~/work/3D-planner`

進入該資料夾。Windows 可在資料夾空白處按 Shift + 右鍵，選「在終端機中開啟」。或自己輸入（路徑改成實際位置）：

```bash
cd C:\work\3D-planner
```

## 4. 安裝專案套件

確認終端機已在專案資料夾（這個資料夾裡要有 `package.json`），然後輸入：

```bash
npm install
```

第一次下載會比較久。等到指令跑完、沒有錯誤訊息即可。

## 5. 啟動

```bash
npm start
```

等到畫面出現：

```text
http://localhost:4200
```

這個終端機視窗要保持開著。

## 6. 用瀏覽器開啟

打開 Chrome 或 Edge，網址列輸入：

[http://localhost:4200](http://localhost:4200)

看得到頁面，前端就跑起來了。

要停掉時，回到剛才的終端機按 `Ctrl + C`。

之後每次要開啟，只要進入專案資料夾，再執行第 5 步的 `npm start`，然後用瀏覽器打開同一個網址。
