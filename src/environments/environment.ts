export const environment = {
  production: false,
  // 根據你的 YAML，API 的基礎路徑
  apiUrl: 'http://211.20.94.219:3000',
  // apiUrl: 'http://192.168.145.120:3000'
  // 同源 /api/interpreter。這台 API 的回應把 Access-Control-Allow-Origin 送了兩次，瀏覽器會直接擋下跨來源讀取。
  // ng serve 與正式 nginx 都把這條路徑轉到 http://192.168.145.150:8080/api/interpreter。
  localOsmInterpreterUrl: '/api/interpreter',
};
