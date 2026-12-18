const fs = require('node:fs');
const path = require('node:path');

// Explicit RTM identities. Adding a new file must never renumber an existing script.
const scripts = [
  ['B01', 'antenna-forms', '天線管理表單'],
  ['B02', 'editor-layout', '編輯器版面'],
  ['B03', 'field-panel-styles', '場域面板樣式'],
  ['B04', 'gis-backend-acceptance', 'GIS 後端驗收（模擬服務）', true],
  ['B05', 'gis-context-menu', 'GIS 右鍵選單'],
  ['B06', 'gis-planning', 'GIS 規劃流程', true],
  ['B07', 'gis-reopened-project', 'GIS 專案重新開啟', true],
  ['B08', 'gis-task-workflow', 'GIS 任務與模擬', ['--request-snapshots', '--network-placement']],
  ['B09', 'map-building-export', '地圖建物及 GLB 匯出', ['--glb-save', '--glb-preview']],
  ['B10', 'material-catalog-forms', '材質管理表單'],
  ['B11', 'new-project', '新增專案', true],
  ['B12', 'object-settings', '物件設定對話框'],
  ['B13', 'pathloss-forms', '路徑損耗模型表單'],
  ['B14', 'planner-dialog-frames', '共用對話框版面'],
  ['B15', 'planner-language', '多語系切換'],
  ['B16', 'planning-goal-dialogs', '規劃目標對話框'],
  ['B17', 'project-map-styles', '專案地圖樣式與操作', true],
  ['B18', 'resource-compatibility', '資源與權限相容性', true],
  ['B19', 'result-heatmap-report', '結果熱圖與 PDF 報表'],
  ['B20', 'ris-catalog-forms', 'RIS 管理表單'],
  ['B21', 'scene-identity', '場景物件識別與同步'],
  ['B22', 'topbar-management-lists', '頂部管理清單'],
];

function suite(mode) {
  if (!['pr', 'full'].includes(mode)) throw new Error('Expected pr or full');
  return scripts.flatMap(([id, slug, title, pr]) => {
    const variants = mode === 'full' || pr === true ? [''] : pr || [];
    return variants.map((flag) => ({
      id,
      title,
      key: flag ? id + '-' + flag.slice(2) : id,
      file: 'scripts/verify-' + slug + '-browser.cjs',
      args: flag ? [flag] : [],
    }));
  });
}

function validateSuite() {
  const files = fs
    .readdirSync(path.join(__dirname, '..'))
    .filter((f) => /^verify-.*-browser\.cjs$/.test(f))
    .sort();
  const expected = suite('full')
    .map((t) => path.basename(t.file))
    .sort();
  if (JSON.stringify(files) !== JSON.stringify(expected))
    throw new Error('Browser script inventory differs from the RTM. Update suites.cjs.');
  for (const mode of ['full', 'pr']) {
    const list = suite(mode);
    if (new Set(list.map((t) => t.key)).size !== list.length)
      throw new Error('Duplicate test key in ' + mode);
  }
}

module.exports = { suite, validateSuite };
