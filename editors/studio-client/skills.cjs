'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { secretText } = require('./features.cjs');

const sources = ['.codeva', '.agents', '.kiro'];
const safeName = name => typeof name === 'string' && /^[a-z0-9][a-z0-9_. -]{0,95}$/i.test(name) && !/[. ]$/.test(name);

async function folder(root, source) {
  if (!sources.includes(source)) throw Error('Choose a known skill source.');
  let dir = await fs.realpath(root);
  for (const part of [source, 'skills']) {
    dir = path.join(dir, part);
    if (!(await fs.lstat(dir)).isDirectory()) throw Error('Skill folders must be local directories without links.');
  }
  return dir;
}

async function listSkills(root) {
  const result = [];
  for (const source of sources) {
    let dir;
    try { dir = await folder(root, source); }
    catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !safeName(entry.name)) continue;
      const file = await fs.lstat(path.join(dir, entry.name, 'SKILL.md')).catch(() => null);
      if (file?.isFile() && file.nlink === 1) {
        result.push({ label: entry.name, description: source + '/skills', source });
      }
    }
  }
  return result.sort((a,b) => a.label.localeCompare(b.label));
}

async function readSkill(root, { label, source }) {
  if (!safeName(label)) throw Error('Invalid skill path.');
  const dir = path.join(await folder(root, source), label);
  const file = path.join(dir, 'SKILL.md');
  if (!(await fs.lstat(dir)).isDirectory() || !(await fs.lstat(file)).isFile() || await fs.realpath(file) !== file) {
    throw Error('Choose a local skill without links.');
  }
  const handle = await fs.open(file, 'r');
  let body;
  try {
    const info = await handle.stat();
    if (info.nlink !== 1 || !info.isFile() || !info.size || info.size > 48000) throw Error('Choose a single text file up to 48 KB.');
    const bytes = Buffer.alloc(info.size + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== info.size) throw Error('Skill changed. Review it again.');
    body = new TextDecoder('utf-8', { fatal:true }).decode(bytes.subarray(0, bytesRead)).trim();
  } finally { await handle.close(); }
  return { file, ...parseSkill(body), scripts: (await fs.readdir(dir)).includes('scripts') };
}

function parseSkill(body) {
  if (typeof body !== 'string' || !body.trim() || body.length > 12000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(body) || secretText(body) || /\bctai_[\w-]{12,}/i.test(body)) {
    throw Error('Choose up to 12,000 characters of plain skill instructions without credentials or hidden control characters.');
  }
  const metadata = body.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '';
  const field = key => metadata.match(new RegExp('^' + key + ':[ \\t]*([^\\r\\n]{1,100})$', 'mi'))?.[1] || 'unspecified';
  return { body, version: field('version'), license: field('license'),
    digest: createHash('sha256').update(body).digest('hex') };
}

function checkReview(expected, current, editor) {
  const doc = editor.document;
  if (current.digest !== expected.digest || current.file !== expected.file || current.scripts !== expected.scripts ||
      !doc || doc.isDirty || doc.isClosed || doc.getText().trim().replaceAll('\r\n', '\n') !== expected.body.replaceAll('\r\n', '\n')) {
    throw Error('Skill changed. Save and review the file again.');
  }
}

async function reviewSkill({ root, rootFor, window, open, draft, state, versions }) {
  const rows = await listSkills(rootFor(root));
  if (!rows.length) return window.showInformationMessage('Add a SKILL.md under .codeva/skills/<name>, .agents/skills/<name> or .kiro/skills/<name> in this project.');
  const choice = await window.showQuickPick(rows, { title:'Project skills', placeHolder:'Choose instructions to preview locally' });
  if (!choice) return;
  const disk = await readSkill(rootFor(root), choice);
  const review = await versions.review(root, choice, disk);
  if (!review) return;
  const { skill, editor } = review;
  const key = 'codeva.reviewedSkill.' + createHash('sha256').update(disk.file).digest('hex');
  const last = state.get(key);
  const status = !last ? 'First use' : last === skill.digest ? 'Previously reviewed' : 'Changed since last use';
  const task = await window.showInputBox({ title: choice.label, prompt: 'Read the skill before adding a task. Leave blank to cancel.', ignoreFocusOut: true });
  if (!task?.trim()) return;
  if (task.length > 2000 || secretText(task) || /\bctai_[\w-]{12,}/i.test(task)) throw Error('Enter a task of up to 2,000 characters without credentials.');
  const detail = [choice.description + '/' + choice.label, review.status, status, 'Version ' + skill.version, 'License ' + skill.license,
    disk.scripts ? 'A scripts folder is present. Scripts will not be loaded.' : 'Only the reviewed Markdown is included.',
    'No tool permission is granted. Sending the draft shares the instructions and your task with the selected model.'].join('\n');
  const accept = 'Prepare draft';
  if (await window.showInformationMessage('Use this skill once?', { modal:true, detail }, accept) !== accept) return;
  const current = await readSkill(rootFor(root), choice);
  await review.recheck();
  checkReview(disk, current, review.diskEditor);
  checkReview(skill, skill, editor);
  rootFor(root);
  await draft(['Task', task.trim(), '', 'Reviewed project guidance for this task only. Ask before running tools or scripts.', skill.body].join('\n'));
  await state.update(key, skill.digest);
}
module.exports = { listSkills, readSkill, reviewSkill, parseSkill, checkReview, safeName, sources };
