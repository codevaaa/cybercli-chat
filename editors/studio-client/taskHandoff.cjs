'use strict';
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const { pagePath } = require('./specs.cjs');
const { secretText } = require('./features.cjs');

const projectId = /^[a-f0-9]{24}$/;
function taskKey(root, spec, task) {
  // The checkbox, line number and completion state can change independently.
  return 'codeva.task.' + createHash('sha256').update(JSON.stringify([root, spec, task.title])).digest('hex');
}
function stage(dossier) {
  const pending = dossier.editor_reviews?.filter(review => review.status === 'pending').length || 0;
  if (pending) return `Review ${pending} change${pending === 1 ? '' : 's'}`;
  if (dossier.blocked) return 'Blocked';
  const tested = dossier.tasks?.filter(t => t.status === 'tested').length || 0;
  if (['build', 'tasks', 'test'].includes(dossier.state)) return `${tested}/${dossier.tasks?.length || 0} tested`;
  return ({ listen: 'Queued', spec: 'Planning', wait_for_user: 'Review plan', judge: 'Reviewing', live: 'Preview ready', done: 'Verified' })[dossier.state] || 'Open project';
}

function createHandoff({ state, window, commands, client, openProject, refresh }) {
  const running = new Set();
  let active;
  function lookup(root, id, task) {
    const value = state.get(taskKey(root, id, task));
    return projectId.test(value || '') ? value : null;
  }
  return {
    describe(root, id, task) {
      const project = lookup(root, id, task);
      if (!project) return;
      return project === active?.id ? active.status : 'Open project';
    },
    observe(id, dossier) {
      const status = dossier && stage(dossier);
      if (active?.id === id && active?.status === status) return;
      active = status ? { id, status } : undefined;
      refresh();
    },
    async handoff(item, resolveTask) {
      const { root, id } = item;
      const { task, doc } = await resolveTask(item);
      const key = taskKey(root, id, task);
      if (running.has(key)) return;
      running.add(key);
      try {
        let project = lookup(root, id, task);
        if (!project) {
          if (task.done) throw new Error('Choose an unfinished task.');
          if (doc.isDirty) throw new Error('Save the checklist before starting a project.');
          const title = task.title;
          const pages = [];
          for (const page of ['requirements', 'design']) {
            const file = await pagePath(root, id, page);
            pages.push(`## ${page}\n${await fs.readFile(file, 'utf8')}`);
          }
          const prompt = `Implement this task from ${id}: ${title}\n\nUse the saved requirements and design below as supporting material. Only implement the requested task.\n\n${pages.join('\n\n')}`;
          if (secretText(prompt)) throw new Error('Remove credentials from the saved specification first.');
          if (Buffer.byteLength(prompt, 'utf8') > 16000) throw new Error('The task and saved documents exceed the 16,000-byte project limit. Use Draft Task in Chat to shorten the request.');
          const approved = await window.showInformationMessage('Create a Codeva project for this task?', {
            modal: true, detail: `${title}\n\nSends the task and saved requirements.md and design.md to Codeva for planning. Review the plan and choose a design before building.`,
          }, 'Create project');
          if (approved !== 'Create project') return;
          // Re-resolve the trusted root and task after the confirmation dialog.
          if ((await resolveTask(item)).doc.isDirty) throw new Error('Save the checklist before starting a project.');
          const value = await client().request('/studio/projects', 'POST', { name: `${id} · ${title}`.slice(0, 100), prompt, pack: 'general' }, AbortSignal.timeout(60000));
          if (!projectId.test(value?.project_id || '')) throw new Error('Codeva returned an invalid project. Check Your projects before retrying.');
          project = value.project_id;
          // Persist before navigation. A failed refresh must not create a second project.
          await state.update(key, project);
        }
        await openProject(project);
        await commands.executeCommand('codeva.dossier.focus');
        refresh();
      } finally { running.delete(key); }
    },
  };
}
module.exports = { createHandoff, stage };
