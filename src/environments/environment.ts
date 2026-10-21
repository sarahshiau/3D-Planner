export const environment = {
  production: false,
  // 根據你的 YAML，API 的基礎路徑
  apiUrl: 'http://211.20.94.219:3000',
  // apiUrl: 'http://192.168.145.120:3000'
  // 後端 POST 回應若重複送出 Access-Control-Allow-Origin，瀏覽器會擋下；屆時可改回同源 '/api/interpreter'（ng serve 與 nginx 仍保留轉發）。
  localOsmInterpreterUrl: 'http://192.168.145.150:8080/api/interpreter',
};
