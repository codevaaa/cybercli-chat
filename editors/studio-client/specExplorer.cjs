'use strict';
const fs = require('node:fs/promises');
const { pages, slug, specRequest, localDraft, checklist, listSpecs, specLocation, pagePath, steeringPath, saveSpec, taskPrompt } = require('./specs.cjs');
const { secretFile } = require('./chat.cjs');
const { createHandoff } = require('./taskHandoff.cjs');
const { secretText } = require('./features.cjs');
const { reviewSkill } = require('./skills.cjs');
const { createSkillVersions } = require('./skillVersions.cjs');
const { createWorkflows } = require('./workflows.cjs');
const hookKey = 'codeva.reviewOnSave';
const pageLabel = page => page[0].toUpperCase() + page.slice(1);
function registerSpecs(vscode, context, { chatClient, client, openProject, controller = {} }) {
  const { workspace, window, commands } = vscode;
  const changed = new vscode.EventEmitter();
  const refresh = () => changed.fire(undefined);
  const handoff = createHandoff({ state: context.workspaceState, window, commands, client, openProject, refresh });
  controller.observeTask = handoff.observe;
  const subscriptions = context.subscriptions;
  const trustedRoots = () => workspace.isTrusted ? (workspace.workspaceFolders || []).filter(f => f.uri.scheme === 'file') : [];
  function rootFor(folder) {
    const root = trustedRoots().find(f => f.uri.fsPath === folder)?.uri.fsPath;
    if (!root) throw new Error('Open a trusted local folder to use specifications.');
    return root;
  }
  async function chooseRoot() {
    const folders = trustedRoots();
    if (!folders.length) throw new Error('Open a trusted local folder to use specifications.');
    if (folders.length === 1) return folders[0].uri.fsPath;
    return (await window.showWorkspaceFolderPick({ placeHolder: 'Choose a folder' }))?.uri.fsPath;
  }
  const handle = (id, run) => subscriptions.push(commands.registerCommand('codeva.' + id, async (...args) => {
    try { return await run(...args); }
    catch (error) {
      if (error.name === 'AbortError') return;
      await window.showErrorMessage(error.name === 'TimeoutError' ? 'Drafting timed out. Try again or start a local draft.' : error.message);
    }
  }));
  const open = async filename => window.showTextDocument(await workspace.openTextDocument(vscode.Uri.file(filename)), { preview: false });
  const versions = createSkillVersions(vscode, context, rootFor, open);
  const draft = query => commands.executeCommand('workbench.action.chat.open', { query, isPartialQuery: true, mode: 'agent' });
  const workflows = createWorkflows({ state: context.workspaceState, window, trustedRoots, eligible, draft, refresh });
  const hookEnabled = () => context.workspaceState.get(hookKey, false) === true;
  const action = (label, icon, command, description) => ({ label, icon, description, command: { command: 'codeva.' + command, title: label } });
  async function taskDocument(root, id) {
    return workspace.openTextDocument(vscode.Uri.file(await pagePath(rootFor(root), id, 'tasks')));
  }
  async function treeChildren(item) {
    if (!item) {
      const rows = [], folders = trustedRoots();
      if (!folders.length) return [{ label: 'Open a trusted local folder', icon: 'shield' }];
      for (const folder of folders) {
        const root = folder.uri.fsPath;
        for (const id of await listSpecs(root)) {
          let description = 'Missing or unreadable tasks';
          try {
            const tasks = checklist((await taskDocument(root, id)).getText());
            description = `${tasks.filter(t => t.done).length}/${tasks.length} complete`;
          } catch { /* Keep the remaining documents available. */ }
          rows.push({ kind: 'spec', id, root, label: id, description: (folders.length > 1 ? folder.name + ' · ' : '') + description, icon: 'notebook', expandable: true });
        }
      }
      if (!rows.length) rows.push(action('New specification', 'add', 'newSpec', 'Feature or bugfix'));
      return rows.concat([
        action('Steering', 'compass', 'steering', 'Project guidance'),
        action('Review on save', 'bell', 'reviewHook', hookEnabled() ? 'On' : 'Off'),
        action('Project skills', 'book', 'useSkill', 'Review before use'),
        action('Skill versions', 'versions', 'manageSkillVersions', 'Pin, compare and roll back'),
        action('Agent workflows', 'sparkle', 'power', `${workflows.count()} actions`),
        { label: 'MCP servers', icon: 'server', command: { command: 'workbench.mcp.listServer', title: 'List MCP servers' } },
      ]);
    }
    if (item.kind === 'spec') return pages.map((page, index) => ({
      kind: 'page', root: item.root, id: item.id, page, label: pageLabel(page),
      icon: ['book', 'symbol-structure', 'checklist'][index], expandable: page === 'tasks',
    }));
    if (item.kind === 'page' && item.page === 'tasks') {
      const doc = await taskDocument(item.root, item.id);
      return checklist(doc.getText()).map(task => ({
        kind: 'task', root: item.root, id: item.id, page: 'tasks', task, label: task.title,
        description: handoff.describe(item.root, item.id, task), icon: task.done ? 'pass-filled' : 'circle-outline',
      }));
    }
    return [];
  }
  const provider = {
    onDidChangeTreeData: changed.event,
    getChildren: treeChildren,
    getTreeItem(item) {
      const row = new vscode.TreeItem(item.label, item.expandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
      row.iconPath = new vscode.ThemeIcon(item.icon);
      row.description = item.description;
      row.contextValue = item.kind;
      row.command = item.command || (item.page ? { command: 'codeva.openSpecPage', title: item.label, arguments: [item] } : undefined);
      return row;
    }
  };
  subscriptions.push(changed, window.registerTreeDataProvider('codeva.specs', provider), workspace.onDidGrantWorkspaceTrust(refresh), workspace.onDidChangeWorkspaceFolders(refresh));
  const watcher = workspace.createFileSystemWatcher('**/.codeva/specs/*/*.md');
  subscriptions.push(watcher, watcher.onDidChange(refresh), watcher.onDidCreate(refresh), watcher.onDidDelete(refresh));
  handle('refreshSpecs', refresh);
  handle('openSpecs', async () => commands.executeCommand(workspace.workspaceFolders?.length ? 'codeva.specs.focus' : 'workbench.action.files.openFolder'));
  async function navigate(resource, offset) {
    const editor = window.activeTextEditor;
    const uri = editor?.document.uri;
    if (uri?.scheme !== 'file' || (resource && (resource.scheme !== 'file' || resource.fsPath !== uri.fsPath))) {
      throw new Error('Activate a local specification page first.');
    }
    const root = rootFor(workspace.getWorkspaceFolder(uri)?.uri.fsPath);
    const { id, page } = specLocation(root, uri.fsPath);
    const { version } = editor.document;
    const selection = editor.selection;
    function checkSource() {
      rootFor(root);
      if (editor !== window.activeTextEditor || editor.document.version !== version ||
        workspace.getWorkspaceFolder(uri)?.uri.fsPath !== root ||
        (selection !== editor.selection && !selection?.isEqual(editor.selection))) {
        throw new Error('The active specification or selection changed. Choose a page again.');
      }
    }
    let target = pages[pages.indexOf(page) + offset];
    if (!offset) {
      const choices = pages.map(name => ({
        label: pageLabel(name), page: name, description: name === page ? 'Current page' : undefined,
      }));
      const choice = await window.showQuickPick(choices, { title: id, placeHolder: 'Go to specification page' });
      if (!choice || choice.page === page) return;
      target = choice.page;
    } else if (!target) {
      return window.showInformationMessage(`${pageLabel(page)} is the ${offset < 0 ? 'first' : 'last'} page of ${id}.`);
    }
    checkSource();
    try {
      await pagePath(root, id, page);
      const filename = await pagePath(root, id, target);
      checkSource();
      const document = await workspace.openTextDocument(vscode.Uri.file(filename));
      checkSource();
      await window.showTextDocument(document, { preview: false });
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('A specification page is missing. Refresh the specification explorer.');
      throw error;
    }
  }
  handle('previousSpecPage', resource => navigate(resource, -1));
  handle('goToSpecPage', resource => navigate(resource, 0));
  handle('nextSpecPage', resource => navigate(resource, 1));
  handle('openSpecPage', async item => {
    if (item.task) {
      const { doc, task } = await currentTask(item);
      rootFor(item.root);
      const editor = await window.showTextDocument(doc, { preview: false });
      const range = editor.document.lineAt(task.line).range;
      editor.selection = new vscode.Selection(range.start, range.end);
      editor.revealRange(range);
    } else await open(await pagePath(rootFor(item.root), item.id, item.page));
  });
  handle('steering', async () => {
    const root = await chooseRoot();
    if (root) await open(await steeringPath(rootFor(root), true));
  });
  let creating = false;
  handle('newSpec', async () => {
    if (creating) return;
    creating = true;
    try {
      const root = await chooseRoot();
      if (!root) return;
      const kind = await window.showQuickPick([{ label: 'Feature', id: 'feature' }, { label: 'Bugfix', id: 'bugfix' }], { title: 'New specification', placeHolder: 'What are you planning?' });
      if (!kind) return;
      const id = await window.showInputBox({ title: 'Name the specification', prompt: 'Folder under .codeva/specs', placeHolder: 'saved-searches', validateInput: value => { try { slug(value); } catch (error) { return error.message; } } });
      if (!id) return;
      if ((await listSpecs(rootFor(root))).includes(slug(id))) throw new Error('That specification already exists.');
      const prompt = await window.showInputBox({ title: 'Describe the change', prompt: 'What should happen? Include acceptance criteria if you have them.', ignoreFocusOut: true });
      if (!prompt) return;
      const options = [
        { label: 'Create a local draft', description: 'No network request' },
        { label: 'Generate with Codeva', description: 'Send only this description · uses credits', generate: true },
      ];
      try {
        await steeringPath(root);
        options.push({ label: 'Generate with steering', description: 'Also send saved .codeva/steering.md · uses credits', generate: true, steering: true });
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const choice = await window.showQuickPick(options, { title: 'Choose how to draft requirements, design and tasks' });
      if (!choice) return;
      let spec;
      if (choice.generate) {
        const guidance = choice.steering ? await fs.readFile(await steeringPath(rootFor(root)), 'utf8') : '';
        const body = specRequest(kind.id, prompt, guidance);
        spec = await window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Drafting specification', cancellable: true }, async (_, token) => {
          const cancel = new AbortController();
          const listener = token.onCancellationRequested(() => cancel.abort());
          try {
            if (token.isCancellationRequested) return;
            const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(120000)]);
            const result = await chatClient().json('/coder/spec', 'POST', body, signal);
            if (!signal.aborted) return result;
          } finally { listener.dispose(); }
        });
        if (!spec) return;
      } else spec = localDraft(kind.id, prompt);
      const file = await saveSpec(rootFor(root), id, spec);
      refresh();
      await commands.executeCommand('codeva.specs.focus');
      await open(file);
    } finally { creating = false; }
  });
  async function currentTask(item) {
    const doc = await taskDocument(item.root, item.id);
    const tasks = checklist(doc.getText());
    const task = tasks.find(t => t.line === item.task.line && t.raw === item.task.raw);
    if (!task) { refresh(); throw new Error('The checklist changed. Select the task again.'); }
    return { doc, task, tasks };
  }
  async function uniqueTask(item) {
    const value = await currentTask(item);
    if (value.tasks.filter(t => t.title === value.task.title).length > 1) throw new Error('Give each task a unique title before linking it to a project.');
    return value;
  }
  handle('handoffTask', item => handoff.handoff(item, uniqueTask));
  handle('nextTask', async item => {
    const doc = await taskDocument(item.root, item.id);
    const task = checklist(doc.getText()).find(t => !t.done);
    if (!task) return window.showInformationMessage('No open checklist tasks remain.');
    return handoff.handoff({ ...item, task }, uniqueTask);
  });
  handle('toggleTask', async item => {
    const { doc, task } = await currentTask(item);
    if (doc.isDirty) throw new Error('Save your current checklist edits first.');
    const edit = new vscode.WorkspaceEdit();
    edit.replace(doc.uri, new vscode.Range(task.line, task.column, task.line, task.column + 1), task.done ? ' ' : 'x');
    if (!await workspace.applyEdit(edit) || !await doc.save()) throw new Error('Could not save the checklist.');
    refresh();
  });
  handle('askTask', async item => {
    const { task } = await currentTask(item);
    await draft(await taskPrompt(rootFor(item.root), item.id, task));
  });
  handle('planSpec', async item => {
    const content = [];
    for (const page of pages) content.push(await fs.readFile(await pagePath(rootFor(item.root), item.id, page), 'utf8'));
    const body = content.join('\n\n');
    if (secretText(body) || body.length > 12000) throw new Error('Remove credentials and keep the combined plan under 12,000 characters.');
    await draft('/plan ' + body);
  });
  handle('useSkill', async () => {
    const root = await chooseRoot();
    if (root) await reviewSkill({ root, rootFor, window, open, draft, state: context.workspaceState, versions });
  });
  handle('manageSkillVersions', async () => {
    const root = await chooseRoot();
    if (root) await versions.manage(root);
  });
  handle('power', workflows.choose);
  function eligible(doc) {
    return workspace.isTrusted && doc.uri.scheme === 'file' && workspace.getWorkspaceFolder(doc.uri) && !secretFile(workspace.asRelativePath(doc.uri, false));
  }
  handle('reviewHook', async () => {
    const enable = !hookEnabled();
    if (enable && await window.showInformationMessage('Offer a review draft when you save code in this workspace? Nothing is sent automatically.', 'Enable') !== 'Enable') return;
    await context.workspaceState.update(hookKey, enable);
    refresh();
  });
  let prompting = false;
  subscriptions.push(workspace.onDidSaveTextDocument(async doc => {
    if (prompting || !hookEnabled() || !eligible(doc) || !/\.(?:[cm]?[jt]sx?|py|rs|go|java|cpp|cs|rb)$/i.test(doc.uri.fsPath)) return;
    prompting = true;
    try {
      const file = workspace.asRelativePath(doc.uri, false);
      const choice = await window.showInformationMessage(`Review ${file}?`, 'Draft review', 'Turn off');
      if (choice === 'Draft review') await draft(`Review the saved file ${JSON.stringify(file)} for regressions. I will attach the relevant code before sending.`);
      if (choice === 'Turn off') { await context.workspaceState.update(hookKey, false); refresh(); }
    } catch (error) { await window.showErrorMessage(error.message); }
    finally { prompting = false; }
  }));
  return provider;
}

module.exports = { registerSpecs };
