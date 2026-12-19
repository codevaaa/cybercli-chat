'use strict';
const { createHash, randomUUID } = require('node:crypto');
const { realpath } = require('node:fs/promises');
const { checkReview, listSkills, parseSkill, readSkill, safeName, sources } = require('./skills.cjs');

const hash = value => createHash('sha256').update(value).digest('hex');
const keyFor = (prefix, choice) => prefix + hash(JSON.stringify([choice.source, choice.label]));
const describe = skill => skill.version + ' · ' + skill.digest.slice(0, 12);
const snapshot = ({body, digest}) => ({body, digest});
function restore(value) {
  const skill = parseSkill(value.body);
  if (skill.digest !== value.digest) throw Error('Invalid skill snapshot.');
  return skill;
}

// One encrypted value per canonical project, source and skill. Never put the
// Markdown, selected task, project path or scripts in the workspace settings.
function decode(raw, prefix, key) {
  if (raw === undefined) return;
  try {
    const {label, source, current, previous} = JSON.parse(raw);
    if (!safeName(label) || !sources.includes(source) || keyFor(prefix, {source, label}) !== key) throw Error();
    return { label, source, current: restore(current), previous: previous && restore(previous) };
  } catch {
    throw Error('Cannot verify this skill pin. Remove it in Manage Skill Versions before reviewing again.');
  }
}

function createSkillVersions(vscode, context, rootFor, open) {
  const { window, workspace, commands } = vscode;
  const { secrets, subscriptions } = context;
  const documents = new Map();
  const pending = new Set();
  const scheme = 'mrcodevaa-skill';
  subscriptions.push(workspace.registerTextDocumentContentProvider(scheme, {
    provideTextDocumentContent(uri) {
      const doc = documents.get(uri.toString());
      if (!doc) return;
      rootFor(doc.root);
      return doc.body;
    }
  }), workspace.onDidCloseTextDocument(doc => documents.delete(doc.uri.toString())),
  { dispose: () => documents.clear() });
  function virtual(root, skill, side) {
    rootFor(root);
    const uri = vscode.Uri.parse(scheme + ':/' + randomUUID() + '/' + side + '-' + skill.digest.slice(0,12) + '.md');
    documents.set(uri.toString(), { root, body: skill.body });
    return uri;
  }
  async function compare(root, label, current, other, side) {
    const left = virtual(root, current, 'pinned'), right = virtual(root, other, side);
    try {
      await commands.executeCommand('vscode.diff', left, right, label + ' · pinned ↔ ' + side, { preview: false });
    } catch (error) {
      documents.delete(left.toString());
      documents.delete(right.toString());
      throw error;
    }
  }
  async function preview(root, skill) {
    const uri = virtual(root, skill, 'pinned');
    try {
      return await window.showTextDocument(await workspace.openTextDocument(uri), {preview:false});
    } catch (error) {
      documents.delete(uri.toString());
      throw error;
    }
  }
  async function project(root) {
    const canonical = await realpath(rootFor(root));
    rootFor(root);
    return 'codeva.skillPin.v1.' + hash(canonical) + '.';
  }
  async function unchanged(root, prefix, key, raw) {
    if (await project(root) !== prefix || await secrets.get(key) !== raw) {
      throw Error('Project or skill pin changed. Review it again.');
    }
    rootFor(root);
  }
  async function review(root, choice, disk) {
    const prefix = await project(root), key = keyFor(prefix, choice);
    const raw = await secrets.get(key);
    const pin = decode(raw, prefix, key);
    rootFor(root);
    const diskEditor = await open(disk.file);
    checkReview(disk, disk, diskEditor);
    let editor = diskEditor;
    const skill = pin?.current ?? disk;
    const status = pin ? 'Pinned revision ' + describe(skill) : 'Project file · unpinned';
    if (pin && skill.digest !== disk.digest) {
      const answer = await window.showQuickPick(['Review pinned version', 'Compare with project file', 'Manage versions'], {
        title: choice.label + ' · Project file differs from the pin', placeHolder: status,
      });
      if (!answer) return;
      await unchanged(root, prefix, key, raw);
      checkReview(disk, await readSkill(rootFor(root), choice), diskEditor);
      if (answer === 'Compare with project file') { await compare(root, choice.label, skill, disk, 'project'); return; }
      if (answer === 'Manage versions') { await manage(root, choice); return; }
      if (answer !== 'Review pinned version') return;
      editor = await preview(root, skill);
    }
    return { skill, editor, diskEditor, status, recheck: () => unchanged(root, prefix, key, raw) };
  }

  async function manage(root, selected) {
    const prefix = await project(root);
    if (!selected) {
      const choices = new Map();
      for (const choice of await listSkills(rootFor(root))) choices.set(keyFor(prefix,choice),choice);
      // Deleted files and invalid snapshots must still have a removal path.
      for (const key of await secrets.keys()) {
        if (!key.startsWith(prefix)) continue;
        const raw = await secrets.get(key);
        if (raw === undefined) continue;
        try {
          const pin = decode(raw, prefix, key);
          choices.set(key, { label: pin.label, source: pin.source, description: pin.source + ' · pinned ' + describe(pin.current), missing: !choices.has(key) });
        } catch {
          choices.set(key, { label:'Unreadable pin', description: key.slice(-12), missing: true });
        }
      }
      if (!choices.size) return window.showInformationMessage('Add a project skill before pinning a version.');
      rootFor(root);
      selected = await window.showQuickPick([...choices].map(([key,row]) => ({ ...row, key })), {title:'Manage skill versions'});
      if (!selected) return;
    }
    const key = selected.key ?? keyFor(prefix, selected);
    if (pending.has(key)) throw Error('Finish the current skill review first.');
    pending.add(key);
    try {
      const raw = await secrets.get(key);
      const pin = selected.missing ? undefined : decode(raw, prefix, key);
      const remove = 'Remove pin';
      let disk;
      if (!selected.missing) {
        try { disk = await readSkill(rootFor(root), selected); }
        catch (error) { if (!pin) throw error; }
      }
      const options = [];
      if (disk && !pin) options.push('Pin project version');
      if (disk && pin && disk.digest !== pin.current.digest) options.push('Compare with project file', 'Replace pin');
      if (pin?.previous && disk) options.push('Compare previous version', 'Roll back pin');
      if (raw !== undefined) options.push(remove);
      rootFor(root);
      if (!options.length) return;
      const action = await window.showQuickPick(options, {
        title: selected.label + ' · ' + (pin ? 'Pinned ' + describe(pin.current) : selected.description),
        placeHolder: disk ? 'Project revision ' + describe(disk) : 'Source unavailable. You can remove the saved pin.',
      });
      if (!action) return;
      await unchanged(root, prefix, key, raw);
      if (action === remove) {
        if (await window.showWarningMessage('Remove the pin and its previous revision for ' + selected.label + '?', {modal:true}, remove) !== remove) return;
        await unchanged(root, prefix, key, raw);
        await secrets.delete(key);
        return window.showInformationMessage('Removed stored revisions. Close any open comparisons to dismiss their previews.');
      }
      const editor = await open(disk.file);
      const current = await readSkill(rootFor(root), selected);
      checkReview(disk, current, editor);
      if (action === 'Compare with project file') return compare(root, selected.label, pin.current, disk, 'project');
      if (action === 'Compare previous version') return compare(root, selected.label, pin.current, pin.previous, 'previous');
      const rollback = action === 'Roll back pin';
      const next = rollback ? pin.previous : disk;
      if (pin) await compare(root, selected.label, pin.current, next, rollback ? 'previous' : 'project');
      const detail = [
        selected.source + '/skills/' + selected.label, 'Version ' + describe(next), 'License ' + next.license,
        'Keep this Markdown and at most one previous revision in local editor secret storage. No scripts are saved.',
        'The project file stays unchanged. Nothing is sent to chat.',
      ].join('\n');
      if (await window.showInformationMessage(action + '?', {modal:true, detail}, action) !== action) return;
      const reviewed = await readSkill(rootFor(root), selected);
      await unchanged(root, prefix, key, raw);
      checkReview(disk, reviewed, editor);
      await secrets.store(key, JSON.stringify({ label:selected.label, source:selected.source, current:snapshot(next), previous:pin && snapshot(pin.current) }));
      // A nonmodal success notification can remain visible after the write.
      // Release the lock in finally without waiting for its dismissal.
      return window.showInformationMessage('Pinned ' + selected.label + ' · ' + describe(next));
    } finally { pending.delete(key); }
  }
  return { manage, review };
}

module.exports = { createSkillVersions };
