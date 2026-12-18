import { localOsmUrls } from './local-osm';

export const environment = {
  production: false,
  // 根據你的 YAML，API 的基礎路徑
  apiUrl: 'http://211.20.94.219:3000',
  // apiUrl: 'http://192.168.145.120:3000'
  ...localOsmUrls,
};
