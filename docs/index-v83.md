# Index v83：分類標題跳轉可見

問題：分類 section 使用固定 scroll-mt-28（112px），固定頁首含橫幅、店名及分類列，實際高度超出 112px，點分類後標題被頁首遮住。

修改：以頁首 getBoundingClientRect().height 向上取整加 12px，寫入 CSS 變數供分類 section 的 scroll-margin-top 使用。ResizeObserver、視窗 resize 及 banner load 時更新，保留原生分類錨點、平滑捲動及原本視覺排版。

JavaScript 語法及分類分組／導覽／排序回歸通過；測試同步加入不同頁首高度的定位留白檢查。初次執行舊的獨立函式測試時，測試環境未載入新增 helper，修正測試環境後重跑通過。

2026-12-20 線上驗收：關閉既有公告後，以分類導覽連結實際點選，等待平滑捲動完成，讀取畫面 DOM 幾何位置。當前 viewport 高度 936px，頁首底部 192.45px。

| 分類 | 標題上緣 | 標題下緣 | 結果 |
|---|---:|---:|---|
| Q彈小點心 | 204.95px | 232.95px | 完整顯示，距頁首約12.5px |
| 清爽時蔬 | 205.45px | 233.45px | 完整顯示，距頁首約13px |

目前瀏覽器工具未調整手機 viewport，未宣稱已完成所有手機尺寸實測。未修改試算表、商品、價格、庫存、登入或下單流程。

網址：https://red-k-heart.github.io/xiaka-order/index.html?v=261220_v83
