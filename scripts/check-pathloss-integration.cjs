// Run against the team's actual local Node path loss engine, with its own versioned input builders.
// This never starts the backend server, loads its .env, or opens a database connection.
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { isDeepStrictEqual } = require('node:util');

function loadReader() {
  const result = buildSync({
    entryPoints: [path.join(__dirname, '../src/app/features/planner/result/result-heatmap-data.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports.ResultHeatmapData;
}

function checkMatrices(Reader, input, output, protocols) {
  const result = {
    input: { ...input, zValue: JSON.stringify(input.map.height[0].sliceHeight) },
    heatmap: { pathLoss: output.heatmap },
  };
  const rows = [];
  for (const protocol of protocols) {
    const wifi = protocol === 'Wi-Fi';
    const modes = {
      sinr: wifi ? 'snrMap' : 'sinrMap',
      rsrp: wifi ? 'rssiMap' : 'rsrpMap',
      dl_rate: 'dlThroughputMap',
      ul_rate: 'ulThroughputMap',
    };
    for (const [mode, key] of Object.entries(modes)) {
      const layers = output.heatmap[protocol]?.[key]?.[input.map.height[0].floorId];
      assert(layers?.length, protocol + ' missing ' + key);
      for (const [index, matrix] of layers.entries()) {
        const sliceHeight = input.map.height[0].sliceHeight[index];
        const reader = new Reader({ protocol, engine: 'pathLoss', sliceHeight });
        const actual = reader.selectFrameData(result, mode, { threshold: 'rsrp_minus_120' })?.matrix.z;
        const cells = matrix.flat().filter(Number.isFinite).length;
        // Engine [x][y] starts at bottom left. The frontend uses row y, column x.
        const expected = cells ? matrix[0].map((_, y) => matrix.map((column) => column[y])) : undefined;
        assert(isDeepStrictEqual(actual, expected), protocol + ' ' + key + ' grid or orientation differs');
        rows.push({ protocol, key, sliceHeight, cells });
      }
    }
  }
  return rows;
}

async function checkPower(engine, build, protocol, Reader) {
  let reference;
  for (const [powerUnit, txPower] of [
    ['dbm', 10 * Math.log10(250)],
    ['mw', 250],
    ['watt', 0.25],
  ]) {
    const input = build();
    input.map.length += input.map.resolution;
    const transmitter = protocol === '5G' ? input.bsList.defaultBs[0] : input.apList.defaultAp[0];
    Object.assign(transmitter, { powerUnit, txPower });
    const output = await engine.run(input);
    const rows = checkMatrices(Reader, input, output, [protocol]);
    const key = protocol === '5G' ? 'rsrpMap' : 'rssiMap';
    const grid = output.heatmap[protocol][key];
    assert(rows.find((row) => row.key === key).cells > 0, 'F36 empty signal grid');
    if (reference)
      assert(
        isDeepStrictEqual(reference, grid),
        'F36 ' + protocol + ' power conversion differs: ' + powerUnit,
      );
    else reference = grid;
  }
}

async function check(root) {
  assert(root && path.isAbsolute(root), 'Set PLANNER_BACKEND_ROOT to the approved backend checkout');
  const Reader = loadReader();
  const engine = require(path.join(root, 'src/engine/pathloss/engine_nodejs'));
  const { GOLDEN_CASES } = require(path.join(root, 'tests/golden/enginePayloads'));
  const suites = { '5g': ['5G'], wifi: ['Wi-Fi'], multi: ['5G', 'Wi-Fi'] };
  for (const [name, protocols] of Object.entries(suites)) {
    const { make } = GOLDEN_CASES.find((entry) => entry.name === name);
    const input = make();
    const output = await engine.run(input);
    const expected = require(path.join(root, 'tests/golden', name + '.golden.json'));
    const clean = JSON.parse(
      JSON.stringify(output, (key, value) => {
        assert(typeof value !== 'number' || Number.isFinite(value), 'Non-finite engine output');
        return value;
      }),
    );
    assert(isDeepStrictEqual(clean, expected), name + ' changed from the backend reference');
    const rows = checkMatrices(Reader, input, output, protocols);
    if (protocols.length === 1) await checkPower(engine, make, protocols[0], Reader);
    console.log(JSON.stringify({ name, referenceMatched: true, powerChecked: protocols.length === 1, rows }));
  }
}

module.exports = { checkMatrices, loadReader, checkPower };
if (require.main === module)
  check(process.env.PLANNER_BACKEND_ROOT).catch((error) => {
    console.error(error.message.split('\n')[0]);
    process.exitCode = 1;
  });
