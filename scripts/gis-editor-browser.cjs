const path = require('node:path');
const { buildSync } = require('esbuild');

const coordinateCodecs = buildSync({
  stdin: {
    contents: 'export { readRelativeMeters, readRelativePoint2D } from "./src/app/utils/api-coordinate.util";',
    resolveDir: path.resolve(__dirname, '..'),
  },
  bundle: true,
  format: 'iife',
  globalName: '__gisCoordinateCodecs',
  minify: true,
  write: false,
}).outputFiles[0].text;

async function installGisEditorAccess(page) {
  await page.addInitScript({ content: `${coordinateCodecs}\nwindow.__gisCoordinateCodecs = __gisCoordinateCodecs;` });
  await page.addInitScript(() => {
    Object.defineProperty(window, '__editScene', {
      configurable: true,
      get() {
        const host = document.querySelector('app-edit-scene');
        return host ? window.ng?.getComponent(host) : undefined;
      },
      set() {},
    });
    const anchor = () => window.__editScene.projectSettings.gpsAnchor;
    const fieldPoint = raw => window.__gisCoordinateCodecs.readRelativeMeters(raw, anchor());
    window.__gisTestCoordinates = {
      fieldPoint,
      worldPoint(raw) {
        const { x, y, z } = fieldPoint(raw);
        const editor = window.__editScene;
        const world = editor.obstacleScene.floorRowToSceneWorld(x, y, z);
        return new editor.floorMesh.position.constructor(world.x, world.y, world.z);
      },
      footprint(raw) {
        return raw.map(point => {
          const { x, y } = window.__gisCoordinateCodecs.readRelativePoint2D(point, anchor());
          return { x, z: y };
        });
      },
    };
  });
}

module.exports = { installGisEditorAccess };
