# 純 5G 專案的 AP 基站

## ADDED Requirements

### Requirement: 依專案網路種類控制 AP 顯示

純 5G 專案必須（SHALL）在編輯選單、場景及結果頁隱藏 AP 基站，並保留專案中原有的 AP 資料。

#### Scenario: 編輯含既有 AP 的純 5G 專案

- **WHEN** 使用者開啟純 5G 專案
- **THEN** 編輯選單不提供新增 AP 的選項，場景及編輯物件清單也不顯示既有 AP。

#### Scenario: 查看純 5G 專案的結果

- **WHEN** 使用者查看純 5G 專案的運算結果，即使歷史資料中含有 AP 基站
- **THEN** 結果場景與面板都不顯示 AP 基站。

#### Scenario: 回到支援 Wi-Fi 的專案網路種類

- **WHEN** 同一專案已有 AP，從純 5G 切換回支援 Wi-Fi 的網路種類
- **THEN** 原有 AP 可再次顯示。
