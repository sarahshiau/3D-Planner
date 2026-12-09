const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

test('GIS, GLB and their panels import each editing event from the same feature module', () => {
  const users = [
    ['pages/EditScene/EditScene.component.ts', ['PlanningModeCommittedEvent', 'FieldCardSelectPayload']],
    ['pages/GLBmap/glbmap.component.ts', ['PlanningModeCommittedEvent', 'FieldCardSelectPayload']],
    ['features/planner/panels/edit-task-panel/edit-task-panel.component.ts', ['PlanningModeCommittedEvent']],
    ['features/planner/panels/edit-field-panel/edit-field-panel.component.ts', ['FieldCardSelectPayload']],
    ['features/planner/panels/right-sidebar/right-sidebar.component.ts', []],
  ];
  const workspace = path.resolve(__dirname, '..');
  const pages = path.join(workspace, 'src/app/pages') + path.sep;
  const sharedImports = new Set();
  for (const [page, events] of users) {
    const file = path.join(workspace, 'src/app', page);
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    const imports = source.statements.filter(ts.isImportDeclaration);
    if (page.startsWith('features/')) {
      for (const declaration of imports) {
        const specifier = declaration.moduleSpecifier.text;
        const imported = path.resolve(specifier.startsWith('.') ? path.dirname(file) : workspace, specifier);
        assert.ok(!imported.startsWith(pages), `${page} imports a page module: ${specifier}`);
      }
    }
    for (const event of events) {
      assert.ok(!source.statements.some(node => node.name?.text === event), `${page} declares ${event} locally`);
      const binding = imports.find(declaration => {
        const names = declaration.importClause?.namedBindings;
        return names && ts.isNamedImports(names) && names.elements.some(element => element.name.text === event);
      });
      assert.ok(binding?.moduleSpecifier.text.startsWith('src/app/features/planner/'), `${page} must import ${event} from the planner feature`);
      assert.ok(binding.importClause.isTypeOnly, `${page} must import ${event} as a type`);
      sharedImports.add(binding.moduleSpecifier.text);
    }
  }
  assert.equal(sharedImports.size, 1);
});
