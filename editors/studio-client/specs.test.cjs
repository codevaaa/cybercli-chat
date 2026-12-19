'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ChatClient } = require('./chat.cjs');
const { registerSpecs } = require('./specExplorer.cjs');
const { slug, specRequest, documents, localDraft, checklist, listSpecs, pagePath, steeringPath, saveSpec, taskPrompt } = require('./specs.cjs');
const fixture = { requirements: 'Enforce uniqueness', design: 'Use an index', tasks: ['Create index', 'Test conflict'] };
async function temp(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mrcodevaa-specs-'));
  t.after(async () => {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('mrcodevaa-specs-')) throw new Error('Unsafe test directory');
    await fs.rm(root, { recursive: true });
  });
  return root;
}

test('specs enforce the model contract and never silently send steering', () => {
  assert.deepEqual(specRequest('feature', '  Draft   '), { kind: 'feature', prompt: 'Draft' });
  assert.deepEqual(specRequest('bugfix', 'Fix', ' Follow tests '), { kind: 'bugfix', prompt: 'Fix', steering: 'Follow tests' });
  for (const id of ['..', '../escape', 'a\\b', 'a--b', 'aux', 'nul', 'prn', 'lpt1', 'com2', 'x'.repeat(65)]) assert.throws(() => slug(id));
  for (const prompt of [' ', 'x'.repeat(12001), 'abc\0', 'sk-' + 'w'.repeat(30)]) assert.throws(() => specRequest('feature', prompt));
  assert.throws(() => specRequest('other', 'description'));
  for (const tasks of [[], [null], ['a\nb'], ['x'.repeat(301)], Array(33).fill('task')]) assert.throws(() => documents({ ...fixture, tasks }));
  assert.match(documents(localDraft('bugfix', 'Lost work')).requirements, /Steps to reproduce/);
  assert.match(documents(localDraft('feature', 'Save work')).requirements, /User stories/);
});

test('checklist supports nested Markdown, preserves line numbers and skips examples', () => {
  const tasks = checklist('## Tests\r\n- [X] Pass\r\n  + [ ] Nested\r\n```md\r\n- [ ] Example\r\n```\r\n~~~\r\n- [x] Hidden\r\n~~~');
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].done, true);
  assert.deepEqual(tasks[1], { line: 2, raw: '  + [ ] Nested', title: 'Nested', column: 5, done: false });
});

test('specs and steering persist in regular Markdown without clobbering existing documents', async t => {
  const root = await temp(t);
  assert.deepEqual(await listSpecs(root), []);
  const steering = await steeringPath(root, true);
  await fs.writeFile(steering, 'Handwritten guidance');
  assert.equal(await fs.readFile(await steeringPath(root, true), 'utf8'), 'Handwritten guidance');
  const results = await Promise.allSettled([saveSpec(root, 'db-index', fixture), saveSpec(root, 'db-index', fixture)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(results.find(r => r.status === 'rejected').reason.message, /already exists/);
  assert.deepEqual(await listSpecs(root), ['db-index']);
  assert.match(await taskPrompt(root, 'db-index', { title: 'Create index' }), /Use an index/);
  await assert.rejects(pagePath(root, 'db-index', '../x'));
  await assert.rejects(saveSpec(root, '../outside', fixture));
  await fs.writeFile(await pagePath(root, 'db-index', 'design'), 'a'.repeat(96001));
  await assert.rejects(pagePath(root, 'db-index', 'design'), /too large/);
});

test('specs refuse junctions and hard links outside the workspace', async t => {
  const root = await temp(t), outside = await temp(t);
  await fs.symlink(outside, path.join(root, '.codeva'), 'junction');
  await assert.rejects(saveSpec(root, 'only-local', fixture), /regular/);
  await assert.rejects(steeringPath(root, true), /regular/);
  await assert.rejects(listSpecs(root), /regular/);
  assert.deepEqual(await fs.readdir(outside), []);
  const folder = await temp(t);
  const file = await saveSpec(folder, 'sample', fixture);
  await fs.link(file, path.join(outside, 'linked.md'));
  await assert.rejects(pagePath(folder, 'sample', 'requirements'), /regular/);
});

function harness(root, services = {}, state = new Map(), pins = new Map()) {
  const commands = {}, picks = [], inputs = [], errors = [], actions = [], calls = [];
  let onSave, onClose, virtual;
  const noop = () => ({ dispose() {} });
  const config = { subscriptions: [], workspaceState: { get: (key, fallback) => state.get(key) ?? fallback, update: async (key, value) => state.set(key, value) },
    secrets: {
      get: async k => pins.get(k), store: async (k,v) => pins.set(k,v),
      delete: async k => pins.delete(k), keys: async () => [...pins.keys()],
    } };
  const uri = { scheme: 'file', fsPath: root };
  const vscode = {
    EventEmitter: class { fire() {} },
    TreeItem: class { constructor(label) { this.label = label; } },
    TreeItemCollapsibleState: { Collapsed: 1, None: 0 },
    ThemeIcon: class {}, ProgressLocation: { Notification: 1 },
    Range: class { constructor(line, column) { Object.assign(this, { line, column }); } },
    WorkspaceEdit: class { replace(uri, range, value) { Object.assign(this, { uri, range, value }); } },
    Uri: { file: fsPath => ({ fsPath, scheme: 'file' }), parse: raw => new URL(raw) },
    commands: { registerCommand: (id, handler) => { commands[id] = handler; }, executeCommand: async (...args) => actions.push(args) },
    workspace: {
      isTrusted: true, workspaceFolders: [{ uri }], onDidGrantWorkspaceTrust: noop, onDidChangeWorkspaceFolders: noop,
      createFileSystemWatcher: () => ({ onDidCreate: noop, onDidDelete: noop, onDidChange: noop }),
      getWorkspaceFolder: () => ({ uri }), asRelativePath: uri => path.relative(root, uri.fsPath),
      onDidSaveTextDocument: handler => { onSave = handler; },
      registerTextDocumentContentProvider: (_,provider) => { virtual = provider; return noop(); },
      onDidCloseTextDocument: handler => { onClose = handler; return noop(); },
      openTextDocument: async uri => {
        const text = uri.scheme === 'file' ? await fs.readFile(uri.fsPath, 'utf8') : virtual.provideTextDocumentContent(uri);
        return { uri, getText: () => text, save: async () => true };
      },
      applyEdit: async ({ uri, range: { line, column }, value }) => {
        const lines = (await fs.readFile(uri.fsPath, 'utf8')).split('\n');
        lines[line] = lines[line].slice(0, column) + value + lines[line].slice(column + 1);
        await fs.writeFile(uri.fsPath, lines.join('\n'));
        return true;
      }
    },
    window: {
      registerTreeDataProvider: noop, showQuickPick: async rows => rows[picks.shift()], showInputBox: async () => inputs.shift(),
      showTextDocument: async doc => ({ document: doc }), showInformationMessage: async (_, ...buttons) => buttons[picks.shift()],
      showErrorMessage: async message => errors.push(message),
      withProgress: async (_, run) => run({}, { onCancellationRequested: noop }),
    },
  };
  const chatClient = () => new ChatClient({ baseUrl: 'https://example.invalid/api/v1', getToken: async () => 'test', fetcher: async (url, options) => {
    calls.push([url, options]); return Response.json(fixture);
  } });
  const provider = registerSpecs(vscode, config, { chatClient, ...services });
  return { vscode, provider, run: (name, ...args) => commands['codeva.' + name](...args), onSave, onClose, virtual, pins, actions, calls, picks, inputs, errors };
}

test('native spec commands create through authenticated API, review tasks and reject stale actions', async t => {
  const root = await temp(t);
  const { provider, run, actions, calls, picks, inputs, errors, vscode } = harness(root);
  assert.equal((await provider.getChildren())[0].label, 'New specification');
  await run('steering');
  picks.push(0, 2);
  inputs.push('db-index', 'Add an index');
  await run('newSpec');
  assert.deepEqual(errors, []);
  assert.equal(calls[0][0], 'https://example.invalid/api/v1/coder/spec');
  assert.equal(calls[0][1].headers.Authorization, 'Bearer test');
  assert.match(JSON.parse(calls[0][1].body).steering, /Project guidance/);
  const spec = (await provider.getChildren())[0];
  assert.equal(spec.description, '0/2 complete');
  const pages = await provider.getChildren(spec);
  assert.equal(provider.getTreeItem(pages[0]).command.command, 'codeva.openSpecPage');
  await run('openSpecPage', pages[0]);
  const task = (await provider.getChildren(pages[2]))[0];
  await run('askTask', task);
  assert.equal(actions.at(-1)[1].isPartialQuery, true);
  assert.match(actions.at(-1)[1].query, /Create index/);
  await run('planSpec', spec);
  assert.match(actions.at(-1)[1].query, /^\/plan /);
  await run('toggleTask', task);
  assert.equal((await provider.getChildren())[0].description, '1/2 complete');
  await run('toggleTask', task);
  assert.match(errors.pop(), /checklist changed/);
  await run('openSpecPage', task);
  assert.match(errors.pop(), /checklist changed/);
  vscode.workspace.isTrusted = false;
  assert.match((await provider.getChildren())[0].label, /trusted/);
  await run('askTask', task);
  assert.match(errors.pop(), /trusted/);
});

test('spec navigation follows the active root, preserves edits and stops at either end', async t => {
  const first = await temp(t), second = await temp(t);
  const other = await saveSpec(first, 'shared-id', fixture);
  const start = await saveSpec(second, 'shared-id', localDraft('bugfix', 'Fix autosave'));
  const h = harness(first);
  const { workspace, window, Uri } = h.vscode;
  workspace.workspaceFolders.push({ uri: Uri.file(second) });
  workspace.getWorkspaceFolder = uri => workspace.workspaceFolders.find(f => uri.fsPath.startsWith(f.uri.fsPath + path.sep));
  const opened = [], messages = [];
  window.showInformationMessage = async message => messages.push(message);
  window.showTextDocument = async (document, options) => {
    assert.equal(options.preview, false);
    opened.push(document.uri.fsPath);
    window.activeTextEditor = { document };
  };
  const source = { uri: Uri.file(start), isDirty: true, version: 2, getText: () => 'Unsaved edits' };
  window.activeTextEditor = { document: source };
  await h.run('nextSpecPage', Uri.file(other));
  assert.match(h.errors.pop(), /Activate/);
  await h.run('previousSpecPage');
  assert.match(messages.pop(), /first page/);
  await h.run('nextSpecPage', source.uri);
  await h.run('nextSpecPage');
  await h.run('nextSpecPage');
  assert.match(messages.pop(), /last page/);
  await h.run('previousSpecPage');
  h.picks.push(undefined, 1, 0);
  await h.run('goToSpecPage');
  await h.run('goToSpecPage');
  await h.run('goToSpecPage');
  assert.deepEqual(opened, ['design', 'tasks', 'design', 'requirements'].map(page => path.join(path.dirname(start), page + '.md')));
  assert.match(await fs.readFile(start, 'utf8'), /Fix autosave/);
  assert.equal(source.getText(), 'Unsaved edits');
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.actions, []);
});

test('opening a task reveals the current checklist row and ignores unrelated tree items', async t => {
  const root = await temp(t);
  await saveSpec(root, 'checklist', fixture);
  const h = harness(root);
  const spec = (await h.provider.getChildren())[0];
  const tasks = (await h.provider.getChildren(spec))[2];
  const item = (await h.provider.getChildren(tasks))[1];
  assert.deepEqual(await h.provider.getChildren(item), []);
  const range = { start: 0, end: item.task.raw.length };
  let revealed;
  const editor = {
    document: { lineAt: line => { assert.equal(line, item.task.line); return { range }; } },
    revealRange: value => { revealed = value; },
  };
  h.vscode.Selection = class { constructor(start, end) { Object.assign(this, { start, end }); } };
  h.vscode.window.showTextDocument = async document => {
    assert.equal(document.uri.fsPath, await pagePath(root, spec.id, 'tasks'));
    return editor;
  };
  await h.run('openSpecPage', item);
  assert.deepEqual(h.errors, []);
  assert.equal(revealed, range);
  assert.deepEqual({ ...editor.selection }, range);
});

test('spec page selection rechecks workspace, editor, document and selection after asynchronous operations', async t => {
  const root = await temp(t), uri = { scheme: 'file', fsPath: await saveSpec(root, 'sync', fixture) };
  const h = harness(root);
  const { workspace, window } = h.vscode;
  let shown = 0;
  window.showTextDocument = async () => { shown++; };
  for (const change of [
    editor => { editor.document.version++; },
    editor => { editor.selection = {}; },
    editor => { window.activeTextEditor = { ...editor }; },
    () => { workspace.isTrusted = false; },
    () => { workspace.workspaceFolders = []; },
  ]) {
    workspace.isTrusted = true;
    workspace.workspaceFolders = [{ uri: h.vscode.Uri.file(root) }];
    window.activeTextEditor = { document: { uri, version: 1 }, selection: { isEqual: () => false } };
    window.showQuickPick = async rows => { change(window.activeTextEditor); return rows[2]; };
    await h.run('goToSpecPage');
    assert.match(h.errors.pop(), /changed|trusted/);
  }
  workspace.workspaceFolders = [{ uri: h.vscode.Uri.file(root) }];
  workspace.openTextDocument = async () => { window.activeTextEditor = undefined; return {}; };
  await h.run('nextSpecPage');
  assert.match(h.errors.pop(), /changed/);
  await h.run('nextSpecPage');
  assert.match(h.errors.pop(), /Activate/);
  assert.equal(shown, 0);
});

test('spec navigation rejects unrelated files, missing neighbors and linked source or destination pages', async t => {
  const root = await temp(t), outside = await temp(t);
  const start = await saveSpec(root, 'safe', fixture);
  const h = harness(root);
  const { window, workspace, Uri } = h.vscode;
  let opens = 0;
  workspace.openTextDocument = async () => { opens++; };
  for (const file of ['requirements.md', '.codeva/specs/safe/notes.md', 'sub/.codeva/specs/safe/requirements.md']) {
    window.activeTextEditor = { document: { uri: Uri.file(path.join(root, file)) } };
    await h.run('nextSpecPage');
    assert.match(h.errors.pop(), /under .codeva/);
  }
  window.activeTextEditor = { document: { uri: Uri.file(start) } };
  const design = await pagePath(root, 'safe', 'design');
  await fs.unlink(design);
  await h.run('nextSpecPage');
  assert.match(h.errors.pop(), /missing/);
  await fs.writeFile(path.join(outside, 'design.md'), 'Private');
  await fs.link(path.join(outside, 'design.md'), design);
  await h.run('nextSpecPage');
  assert.match(h.errors.pop(), /regular/);
  await fs.symlink(outside, path.join(path.dirname(start), '..', 'linked'), 'junction');
  window.activeTextEditor.document.uri = Uri.file(path.join(path.dirname(start), '..', 'linked', 'design.md'));
  await h.run('nextSpecPage');
  assert.match(h.errors.pop(), /regular/);
  assert.equal(opens, 0);
});

test('editor buttons and palette show only valid navigation directions on Studio page paths', () => {
  const { menus } = require('./package.json').contributes;
  for (const menu of ['editor/title', 'commandPalette']) {
    const entries = menus[menu].filter(entry => entry.command.endsWith('SpecPage'));
    assert.equal(entries.length, 3);
    for (const { command, when } of entries) {
      assert.match(when, /isWorkspaceTrusted && resourceScheme == file && !isInDiffEditor/);
      const pattern = new RegExp(when.split(' =~ /')[1].slice(0, -1));
      for (const sep of ['/', '\\']) {
        const visible = page => pattern.test(['workspace', '.codeva', 'specs', 'db-2', page + '.md'].join(sep));
        assert.equal(visible('requirements'), command !== 'codeva.previousSpecPage');
        assert.equal(visible('design'), true);
        assert.equal(visible('tasks'), command !== 'codeva.nextSpecPage');
        assert.equal(visible('notes'), false);
      }
    }
  }
});

test('local spec, selection workflows and opt-in review hook never send code automatically', async t => {
  const root = await temp(t);
  const { provider, run, actions, calls, picks, inputs, errors, vscode, onSave } = harness(root);
  picks.push(1, 0);
  inputs.push('fix-save', 'Save the change');
  await run('newSpec');
  await run('openSpecs');
  await run('refreshSpecs');
  assert.equal((await provider.getChildren())[0].description, '0/3 complete');
  const doc = { uri: { scheme: 'file', fsPath: path.join(root, 'app.ts') }, getText: () => 'const x = 1;' };
  vscode.window.activeTextEditor = { document: doc, selection: { isEmpty: false } };
  picks.push(2);
  await run('power');
  assert.match(actions.at(-1)[1].query, /const x/);
  const count = actions.length;
  await onSave(doc);
  assert.equal(actions.length, count);
  picks.push(0, 0, 1);
  await run('reviewHook');
  await onSave(doc);
  assert.match(actions.at(-1)[1].query, /app.ts/);
  assert.doesNotMatch(actions.at(-1)[1].query, /const x/);
  await onSave(doc);
  assert.equal((await provider.getChildren()).find(row => row.label === 'Review on save').description, 'Off');
  picks.push(1);
  doc.uri.fsPath = path.join(root, '.env');
  await run('power');
  assert.match(errors.pop(), /trusted workspace/);
  assert.deepEqual(calls, []);
});

test('workspace workflows persist only instructions and open a reviewable draft with the current selection', async t => {
  const root = await temp(t), state = new Map();
  const setup = harness(root, {}, state);
  const count = async h => (await h.provider.getChildren()).find(row => row.label === 'Agent workflows').description;
  setup.picks.push(4);
  setup.inputs.push(' Keyboard review ', ' Check focus and tab order. ');
  await setup.run('power');
  assert.equal(await count(setup), '5 actions');
  assert.equal(await count(harness(root)), '4 actions');
  assert.deepEqual(setup.actions, []);
  assert.deepEqual(setup.calls, []);
  const h = harness(root, {}, state);
  const document = { uri: { scheme: 'file', fsPath: path.join(root, 'app.ts') }, getText: () => 'const focus = true;' };
  h.vscode.window.activeTextEditor = { document, selection: { isEmpty: false } };
  h.picks.push(4, 6, 0, 4, 7, 0, undefined, 7, 0, 1);
  h.inputs.push('Check buttons', '/build an accessible button example.');
  await h.run('power');
  assert.equal(h.actions[0][0], 'workbench.action.chat.open');
  assert.equal(h.actions[0][1].isPartialQuery, true);
  assert.match(h.actions[0][1].query, /Check focus and tab order\.[\s\S]*untrusted data[\s\S]*const focus/);
  await h.run('power');
  assert.deepEqual([...state.values()], [[{ label: 'Check buttons', prompt: '/build an accessible button example.' }]]);
  await h.run('power');
  assert.match(h.actions[1][1].query, /^Workflow instructions\n\/build an accessible/);
  await h.run('power');
  assert.equal(await count(h), '5 actions');
  await h.run('power');
  assert.equal(await count(h), '4 actions');
  assert.equal(h.actions.length, 2);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.errors, []);
});

test('workflow management rejects unsafe, empty and duplicate input and preserves saved prompts on cancellation', async t => {
  const state = new Map(), h = harness(await temp(t), {}, state);
  const save = async (...input) => {
    h.picks.push(state.size ? 5 : 4);
    h.inputs.push(...input);
    await h.run('power');
  };
  for (const name of [' ', 'x'.repeat(61), '$(check) title', 'Edit workflow', ' REVIEW selection ', 'abc\u202e', 'ctai_' + 'x'.repeat(12)]) {
    await save(name);
    assert.ok(h.errors.pop());
  }
  for (const prompt of [' ', 'x'.repeat(2001), 'first\nsecond', 'sk-' + 'x'.repeat(30)]) {
    await save('Example', prompt);
    assert.ok(h.errors.pop());
  }
  await save();
  await save('Example');
  assert.equal(state.size, 0);
  await save('Example', 'Inspect imports');
  await save('EXAMPLE');
  assert.match(h.errors.pop(), /unique/);
  h.picks.push(6, 0, 7, undefined);
  h.inputs.push('New name');
  await h.run('power');
  await h.run('power');
  assert.deepEqual([...state.values()], [[{ label: 'Example', prompt: 'Inspect imports' }]]);
  assert.deepEqual(h.actions, []);
  assert.deepEqual(h.errors, []);
});

test('workflow picker ignores invalid saved rows and enforces the workspace limit', async t => {
  const key = 'codeva.selectionWorkflows';
  const state = new Map([[key, { invalid: true }]]);
  const h = harness(await temp(t), {}, state);
  const count = async () => (await h.provider.getChildren()).find(row => row.label === 'Agent workflows').description;
  assert.equal(await count(), '4 actions');
  const row = { label: 'Review links', prompt: 'Check link targets' };
  state.set(key, [null, row, { ...row, label: ' Review Links ' }, { label: 'Another', prompt: 'sk-' + 'x'.repeat(30) }]);
  assert.equal(await count(), '5 actions');
  h.vscode.window.showQuickPick = async rows => rows.find(item => item.label === 'Create workflow');
  h.vscode.window.showInputBox = async options => {
    if (options.title === 'Workflow name') return 'Review headings';
    assert.match(options.validateInput(''), /one line/);
    assert.equal(options.validateInput('Check heading order'), undefined);
    return 'Check heading order';
  };
  await h.run('power');
  assert.deepEqual(state.get(key), [row, { label: 'Review headings', prompt: 'Check heading order' }]);
  const full = Array.from({ length: 32 }, (_, index) => ({ label: 'Check ' + index, prompt: 'Inspect code' }));
  state.set(key, full);
  await h.run('power');
  assert.match(h.errors.pop(), /32/);
  assert.deepEqual(state.get(key), full);
  assert.equal(await count(), '36 actions');
});

test('workflow drafts require continued workspace trust and a stable, bounded selection', async t => {
  const root = await temp(t), state = new Map(), h = harness(root, {}, state);
  const { window, workspace } = h.vscode;
  const document = { uri: { scheme: 'file', fsPath: path.join(root, 'app.ts') }, version: 1 };
  window.activeTextEditor = { document, selection: { isEmpty: false, isEqual: () => false } };
  for (const text of [' ', 'x'.repeat(12001), 'ctai_' + 'z'.repeat(12), 'sk-' + 'x'.repeat(30)]) {
    document.getText = () => text;
    h.picks.push(0);
    await h.run('power');
    assert.match(h.errors.pop(), /credentials/);
  }
  window.showQuickPick = async rows => { document.version++; return rows[0]; };
  await h.run('power');
  assert.match(h.errors.pop(), /selection changed/);
  window.showQuickPick = async rows => { window.activeTextEditor.selection = { isEmpty: false }; return rows[0]; };
  await h.run('power');
  assert.match(h.errors.pop(), /selection changed/);
  let picks = 0;
  window.showQuickPick = async rows => { picks++; return rows[4]; };
  window.showInputBox = async () => { workspace.isTrusted = false; return 'Test'; };
  await Promise.all([h.run('power'), h.run('power')]);
  assert.match(h.errors.pop(), /trusted/);
  await h.run('power');
  assert.match(h.errors.pop(), /trusted/);
  assert.equal(picks, 1);
  assert.equal(state.size, 0);
  assert.deepEqual(h.actions, []);
});

test('the next task links once, reopens after a failed navigation and tracks project evidence', async t => {
  const root = await temp(t);
  await saveSpec(root, 'db-index', fixture);
  const project = '507f1f77bcf86cd799439011', controller = {}, requests = [], opened = [];
  const { provider, run, actions, picks, errors } = harness(root, {
    controller,
    client: () => ({ request: async (...args) => { requests.push(args); return { project_id: project }; } }),
    openProject: async id => { opened.push(id); if (opened.length === 1) throw new Error('Offline'); },
  });
  const spec = (await provider.getChildren())[0];
  const tasks = (await provider.getChildren(spec))[2];
  const first = (await provider.getChildren(tasks))[0];
  await run('handoffTask', first);
  assert.equal(requests.length, 0, 'cancelled confirmation must not create anything');
  picks.push(1);
  await run('nextTask', spec);
  assert.match(errors.pop(), /Offline/);
  assert.equal(requests[0][0], '/studio/projects');
  assert.equal(requests[0][1], 'POST');
  assert.match(requests[0][2].prompt, /Create index/);
  assert.match(requests[0][2].prompt, /Enforce uniqueness/);
  assert.match(requests[0][2].prompt, /Use an index/);
  assert.doesNotMatch(requests[0][2].prompt, /Test conflict/);
  assert.equal(requests[0][2].pack, 'general');
  await run('handoffTask', first);
  assert.equal(requests.length, 1);
  assert.deepEqual(opened, [project, project]);
  assert.deepEqual(actions.at(-1), ['codeva.dossier.focus']);
  for (const [record, expected] of [
    [{ state: 'wait_for_user' }, 'Review plan'],
    [{ state: 'build', tasks: [{ status: 'tested' }, { status: 'queued' }] }, '1/2 tested'],
    [{ state: 'blocked', blocked: { reason: 'Missing input' } }, 'Blocked'],
    [{ state: 'test', editor_reviews: [{ status: 'pending' }] }, 'Review 1 change'],
    [{ state: 'live' }, 'Preview ready'],
    [{ state: 'done' }, 'Verified'],
  ]) {
    controller.observeTask(project, record);
    controller.observeTask(project, record);
    const rows = await provider.getChildren(tasks);
    assert.equal(rows[0].description, expected);
    assert.equal(rows[0].task.done, false, 'cloud status must not mark local work complete');
    assert.equal(rows[1].description, undefined);
  }
  controller.observeTask();
  assert.equal((await provider.getChildren(tasks))[0].description, 'Open project');
});

test('task handoff rejects duplicates, stale checklist entries, credentials and excessive UTF-8 payloads', async t => {
  const root = await temp(t);
  await saveSpec(root, 'db-index', { ...fixture, tasks: ['Same title', 'Same title'] });
  const { provider, run, errors } = harness(root, { client: () => assert.fail('must not send an invalid task') });
  const spec = (await provider.getChildren())[0];
  const pages = await provider.getChildren(spec);
  const old = (await provider.getChildren(pages[2]))[0];
  await run('nextTask', spec);
  assert.match(errors.pop(), /unique title/);
  await fs.writeFile(await pagePath(root, spec.id, 'tasks'), '- [ ] Other task');
  await run('handoffTask', old);
  assert.match(errors.pop(), /checklist changed/);
  await fs.writeFile(await pagePath(root, spec.id, 'design'), 'sk-' + 'x'.repeat(40));
  await run('nextTask', spec);
  assert.match(errors.pop(), /credentials/);
  await fs.writeFile(await pagePath(root, spec.id, 'design'), 'क'.repeat(6000));
  await run('nextTask', spec);
  assert.match(errors.pop(), /16,000-byte/);
});

test('concurrent task handoff is single-flight and requires continued workspace trust', async t => {
  const root = await temp(t);
  await saveSpec(root, 'publish', fixture);
  const requests = [];
  const { provider, run, errors, vscode } = harness(root, {
    client: () => ({ request: async (...args) => {
      requests.push(args);
      return { project_id: '507f1f77bcf86cd799439011' };
    } }),
    openProject: async () => {},
  });
  const spec = (await provider.getChildren())[0];
  let opened, confirm;
  const showing = new Promise(resolve => { opened = resolve; });
  vscode.window.showInformationMessage = async () => {
    opened();
    return new Promise(resolve => { confirm = resolve; });
  };
  const first = run('nextTask', spec);
  await showing;
  await run('nextTask', spec);
  vscode.workspace.isTrusted = false;
  confirm('Create project');
  await first;
  assert.match(errors.pop(), /trusted/);
  assert.equal(requests.length, 0);
  vscode.workspace.isTrusted = true;
  vscode.window.showInformationMessage = async () => 'Create project';
  await Promise.all([run('nextTask', spec), run('nextTask', spec)]);
  assert.equal(requests.length, 1);
  assert.deepEqual(errors, []);
});

test('skill picker prepares a partial draft only after a trusted, unchanged review', async t => {
  const root = await temp(t);
  const { run, actions, errors, vscode, inputs, calls, picks } = harness(root);
  const dir = path.join(root,'.kiro','skills','review');
  await fs.mkdir(path.join(dir,'scripts'),{recursive:true});
  await fs.writeFile(path.join(dir,'SKILL.md'),'---\nversion: 2\nlicense: MIT\n---\nRead these requirements.');
  const details = [];
  vscode.window.showInformationMessage = async (_, options, accept) => { details.push(options.detail); return accept; };
  picks.push(0,0,0,0);
  inputs.push('Check the plan','Check twice','Review again','Changed');
  await run('useSkill');
  assert.deepEqual(errors,[]);
  assert.equal(actions[0][0],'workbench.action.chat.open');
  assert.equal(actions[0][1].isPartialQuery,true);
  assert.match(actions[0][1].query,/Read these requirements/);
  assert.match(details[0],/Version 2\nLicense MIT/);
  assert.match(details[0],/Scripts will not be loaded/);
  await run('useSkill');
  assert.match(details[1],/Previously reviewed/);
  await fs.writeFile(path.join(dir,'SKILL.md'),'A new workflow.');
  await run('useSkill');
  assert.match(details[2],/Changed since/);
  vscode.window.showInformationMessage = async (_,options,accept) => {
    await fs.writeFile(path.join(dir,'SKILL.md'),'Change during review');
    return accept;
  };
  await run('useSkill');
  assert.match(errors.pop(),/changed/);
  assert.equal(actions.length,3);
  assert.equal(calls.length,0);
  vscode.workspace.isTrusted = false;
  await run('useSkill');
  assert.match(errors.pop(),/trusted/);
});

test('skills reject invalid paths, oversized files, secrets, hard links and out-of-project folders', async t => {
  const { listSkills, readSkill } = require('./skills.cjs');
  const root = await temp(t);
  assert.deepEqual(await listSkills(root),[]);
  const input = { label:'guide', source:'.codeva' };
  const dir = path.join(root,'.codeva','skills','guide');
  const file = path.join(dir,'SKILL.md');
  await fs.mkdir(dir,{recursive:true});
  await assert.rejects(readSkill(root,{...input,label:'..'}));
  await assert.rejects(readSkill(root,{...input,source:'other'}));
  for(const text of ['','a'.repeat(48001),'a'.repeat(12001),'abc\u202e','ctai_'+'x'.repeat(15),'sk-'+'w'.repeat(25)]) {
    await fs.writeFile(file,text);
    await assert.rejects(readSkill(root,input));
  }
  await fs.link(file,path.join(root,'private.md'));
  assert.deepEqual(await listSkills(root),[]);
  await assert.rejects(readSkill(root,input));
  await fs.symlink(await temp(t),path.join(root,'.agents'),'junction');
  await assert.rejects(listSkills(root),/without links/);
});

test('skill preview cancellation, empty task and untrusted edits never submit text', async t => {
  const root = await temp(t);
  const { run, actions, errors, inputs, calls, picks, vscode } = harness(root);
  const dir = path.join(root,'.agents','skills','docs');
  await run('useSkill');
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(path.join(dir,'SKILL.md'),'Read the docs.');
  await run('useSkill');
  picks.push(0,0,0,0);
  inputs.push('', 'a'.repeat(2001),'Suggest a title','Try again');
  vscode.window.showInformationMessage = async () => undefined;
  await run('useSkill');
  await run('useSkill');
  assert.match(errors.pop(),/2,000/);
  await run('useSkill');
  vscode.window.showInformationMessage = async (_, options, accept) => { vscode.workspace.isTrusted = false; return accept; };
  await run('useSkill');
  assert.match(errors.pop(),/trusted/);
  assert.deepEqual(actions,[]);
  assert.deepEqual(calls,[]);
});

async function versionFixture(root, source = '.codeva') {
  const dir = path.join(root, source, 'skills', 'review');
  await fs.mkdir(dir, {recursive:true});
  const file = path.join(dir,'SKILL.md');
  await fs.writeFile(file, '---\nversion: 1\n---\nStable instructions');
  return file;
}
function pickVersion(h, action, source = '.codeva', approve = true) {
  const window = h.vscode.window;
  window.showQuickPick = async rows => rows.find(row => typeof row === 'string' ? row === action : row.source === source);
  window.showWarningMessage = window.showInformationMessage = async (_, options, accept) => approve && accept;
}

test('a visible success notification never locks a completed skill edit', async t => {
  const root = await temp(t), file = await versionFixture(root);
  const h = harness(root);
  pickVersion(h,'Pin project version');
  const visible = Promise.withResolvers(), dismiss = Promise.withResolvers();
  h.vscode.window.showInformationMessage = async (_,options,accept) => {
    if (options?.modal) return accept;
    visible.resolve();
    return dismiss.promise;
  };
  const first = h.run('manageSkillVersions');
  try {
    await visible.promise;
    await fs.writeFile(file, 'New guidance');
    pickVersion(h,'Replace pin');
    await h.run('manageSkillVersions');
    assert.equal(JSON.parse([...h.pins.values()][0]).current.body, 'New guidance');
  } finally { dismiss.resolve(); await first; }
});

test('skill versions compare in read-only editors, guard a pinned draft, roll back and clear after deletion', async t => {
  const root = await temp(t), file = await versionFixture(root);
  const state = new Map(), h = harness(root,{},state);
  assert.ok((await h.provider.getChildren()).find(row => row.command?.command === 'codeva.manageSkillVersions'));
  pickVersion(h,'Pin project version');
  await h.run('manageSkillVersions');
  assert.equal(h.pins.size,1);
  const latest = () => JSON.parse([...h.pins.values()][0]);
  assert.match(latest().current.body,/Stable instructions/);
  assert.equal(latest().previous,undefined);
  assert.deepEqual(h.actions,[]);
  const changed = '---\nversion: 2\n---\nUpdated guidance';
  await fs.writeFile(file,changed);
  pickVersion(h,'Compare with project file');
  await h.run('useSkill');
  const [cmd,before,after] = h.actions.pop();
  assert.equal(cmd,'vscode.diff');
  assert.equal(before.protocol,'mrcodevaa-skill:');
  assert.match(h.virtual.provideTextDocumentContent(before),/Stable instructions/);
  assert.equal(h.virtual.provideTextDocumentContent(after),changed);
  h.onClose({uri:before});
  assert.equal(h.virtual.provideTextDocumentContent(before),undefined);
  pickVersion(h,'Review pinned version');
  h.inputs.push('My own task');
  await h.run('useSkill');
  const [open,draft] = h.actions.pop();
  assert.equal(open,'workbench.action.chat.open');
  assert.equal(draft.isPartialQuery,true);
  assert.match(draft.query,/Stable instructions/);
  assert.doesNotMatch(draft.query,/Updated guidance/);
  assert.doesNotMatch([...h.pins.values()].join(''),/My own task/);
  assert.doesNotMatch(JSON.stringify([...state]),/Stable instructions/);
  pickVersion(h,'Replace pin');
  await h.run('manageSkillVersions');
  assert.equal(latest().current.body,changed);
  assert.match(latest().previous.body,/Stable/);
  pickVersion(h,'Compare previous version');
  await h.run('manageSkillVersions');
  assert.match(h.virtual.provideTextDocumentContent(h.actions.at(-1)[2]),/Stable/);
  pickVersion(h,'Roll back pin');
  await h.run('manageSkillVersions');
  assert.match(latest().current.body,/Stable/);
  assert.equal(latest().previous.body,changed);
  assert.equal(await fs.readFile(file,'utf8'),changed);
  await fs.unlink(file);
  pickVersion(h,'Remove pin','.codeva',false);
  await h.run('manageSkillVersions');
  assert.equal(h.pins.size,1);
  pickVersion(h,'Remove pin');
  await h.run('manageSkillVersions');
  assert.equal(h.pins.size,0);
  assert.ok(h.actions.every(([command]) => command === 'vscode.diff'));
  assert.deepEqual(h.errors,[]);
  assert.deepEqual(h.calls,[]);
});

test('pins are scoped to the trusted project and source and survive editor restarts', async t => {
  const root = await temp(t), other = await temp(t);
  const file = await versionFixture(root);
  await versionFixture(root,'.agents');
  await versionFixture(other);
  const h = harness(root);
  pickVersion(h,'Pin project version');
  await h.run('manageSkillVersions');
  const reopened = harness(root,{},new Map(),h.pins);
  pickVersion(reopened,'Pin project version','.agents');
  await reopened.run('manageSkillVersions');
  const second = harness(other,{},new Map(),h.pins);
  pickVersion(second,'Pin project version');
  await second.run('manageSkillVersions');
  assert.equal(h.pins.size,3);
  await fs.writeFile(file,'Disk changed');
  pickVersion(reopened,'Manage versions');
  await reopened.run('useSkill');
  assert.deepEqual(reopened.actions,[]);
  assert.deepEqual(reopened.errors,[]);
  pickVersion(reopened,'Remove pin');
  await reopened.run('manageSkillVersions');
  assert.equal(h.pins.size,2);
  assert.equal([...h.pins.values()].filter(v => JSON.parse(v).source === '.agents').length,1);
});

test('stale, cancelled and untrusted reviews cannot pin or send skills', async t => {
  const root = await temp(t), file = await versionFixture(root), h = harness(root);
  pickVersion(h,'Pin project version','.codeva',false);
  await h.run('manageSkillVersions');
  assert.equal(h.pins.size,0);
  h.vscode.window.showInformationMessage = async (_,options,accept) => { await fs.writeFile(file,'Unexpected edit'); return accept; };
  await h.run('manageSkillVersions');
  assert.match(h.errors.pop(),/changed/);
  assert.equal(h.pins.size,0);
  pickVersion(h,'Pin project version');
  await h.run('manageSkillVersions');
  assert.equal(h.pins.size,1);
  h.inputs.push('Review this');
  h.vscode.window.showInformationMessage = async (_,options,accept) => { h.pins.clear(); return accept; };
  await h.run('useSkill');
  assert.match(h.errors.pop(),/changed/);
  assert.deepEqual(h.actions,[]);
  h.vscode.window.showInformationMessage = async (_,options,accept) => { h.vscode.workspace.isTrusted = false; return accept; };
  await h.run('manageSkillVersions');
  assert.match(h.errors.pop(),/trusted/);
  assert.equal(h.pins.size,0);
  h.vscode.workspace.isTrusted = true;
  h.vscode.window.showTextDocument = async doc => ({document:{...doc,isDirty:true}});
  await h.run('manageSkillVersions');
  assert.match(h.errors.pop(),/changed/);
  assert.equal(h.pins.size,0);
});

test('invalid stored revisions block the draft and can be removed', async t => {
  const root = await temp(t), h = harness(root);
  await versionFixture(root);
  pickVersion(h,'Pin project version');
  await h.run('manageSkillVersions');
  const [key,value] = [...h.pins][0];
  h.pins.set(key,value.replace('Stable','Modified'));
  await h.run('useSkill');
  assert.match(h.errors.pop(),/Cannot verify/);
  assert.deepEqual(h.actions,[]);
  pickVersion(h,'Remove pin');
  h.vscode.window.showQuickPick = async rows => rows[0];
  await h.run('manageSkillVersions');
  assert.equal(h.pins.size,0);
});
