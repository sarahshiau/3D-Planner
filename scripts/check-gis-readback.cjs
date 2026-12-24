// Optional read-only verification of a result that the acceptance browser just created.
// The caller owns the pool and its credentials. No DB contents are written to traces.
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');

const protocols = { '5G': ['cellular'], WiFi: ['wifi'], '5G+WiFi': ['cellular', 'wifi'] };
const signals = {
  cellular: { sinrMap: 'sinr_map', rsrpMap: 'rsrp_map' },
  wifi: { snrMap: 'snr_map', rssiMap: 'rssi_map' },
};
const rates = { dlThroughputMap: 'dl_throughput_map', ulThroughputMap: 'ul_throughput_map' };

async function checkReadback(pool, { network, goal, projectName, project, run, before, after }) {
  assert(
    Object.hasOwn(protocols, network) && /^GISQA[A-Za-z0-9]+$/.test(projectName) && project && run,
    'Only check a dedicated GIS acceptance task',
  );
  const connection = await pool.getConnection();
  try {
    await connection.query('START TRANSACTION READ ONLY');
    const [tasks] = await connection.execute(
      'SELECT id, group_id, protocol, mode, result FROM task WHERE task_name = ? AND id IN (?, ?)',
      [projectName, project, run],
    );
    const saved = tasks.find((row) => row.id === run);
    const draft = tasks.find((row) => row.id === project);
    assert(
      saved &&
        draft &&
        Number(saved.result) === 1 &&
        Number(saved.group_id) > 0 &&
        saved.group_id === draft.group_id &&
        saved.mode === (goal ? 'plan' : 'simulate') &&
        saved.protocol === (network === '5G+WiFi' ? 'multi' : protocols[network][0]),
      'Stored task, group, protocol, mode or result status differs',
    );
    const [rows] = await connection.execute(
      'SELECT protocol, floor_id, sinr_map, rsrp_map, snr_map, rssi_map, dl_throughput_map, ul_throughput_map ' +
        'FROM output_heatmap WHERE task_id = ?',
      [run],
    );
    let layers = 0;
    let cells = 0;
    for (const protocol of protocols[network]) {
      const label = protocol === 'cellular' ? '5G' : 'Wi-Fi';
      const actual = rows.filter((row) => row.protocol === protocol);
      assert(actual.length > 0, label + ' missing stored heatmap');
      const floors = actual.map((row) => String(row.floor_id)).sort();
      for (const [name, column] of Object.entries({ ...signals[protocol], ...rates })) {
        const live = before?.[label]?.[name];
        const reopened = after?.[label]?.[name];
        assert(
          isDeepStrictEqual(floors, Object.keys(live ?? {}).sort()) && isDeepStrictEqual(live, reopened),
          label + ' ' + name + ' floors or values changed on reopen',
        );
        for (const row of actual) {
          const values = JSON.parse(row[column]);
          assert(
            Array.isArray(values) && values.length && isDeepStrictEqual(values, live[row.floor_id]),
            label + ' ' + name + ' differs from the persisted grid',
          );
          for (const matrix of values) {
            assert(
              matrix?.[0]?.length &&
                matrix.every(
                  (line) =>
                    Array.isArray(line) &&
                    line.length === matrix[0].length &&
                    line.every((cell) => cell === null || Number.isFinite(cell)),
                ),
              'Invalid grid',
            );
            layers++;
            cells += matrix.length * matrix[0].length;
          }
        }
      }
    }
    assert(
      rows.every((row) => protocols[network].includes(row.protocol)),
      'Unexpected stored protocol',
    );
    return { layers, cells };
  } finally {
    try {
      await connection.rollback();
    } finally {
      connection.release();
    }
  }
}

module.exports = { checkReadback };
