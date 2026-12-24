import { localOsmUrls } from './local-osm';

export const environment = {
  production: false,
  // The web server proxies API requests on the same origin as the document.
  apiUrl: '',
  ...localOsmUrls,
};
