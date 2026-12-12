// Bundled instructions are opt-in per message. These identifiers never resolve
// against the filesystem and the prompts do not change tool permissions.
export const builtinSkills = [
  {
    name:'trace-bug', description:'Reproduce a bug, narrow it down and test the fix.',
    instructions:'Start with the smallest failing example. Trace the first incorrect state across the relevant calls, list competing explanations and eliminate them with observations. Add a regression check that fails on the original behavior. Make the smallest root-cause fix and rerun the check and its neighbors. Report reproduction steps and any untested environment.'
  },
  {
    name:'review-diff', description:'Review changes for regressions with file and line references.',
    instructions:'Review the current diff in context. For changed contracts, inspect callers and persisted formats. Check cancellation, retries, concurrent changes and permission boundaries. Prioritize concrete regressions by impact with a file location, triggering example and suggested test. Distinguish observed defects from uncertainty. Leave the worktree unchanged during review.'
  },
  {
    name:'map-project', description:'Follow a feature across the UI, API and data store.',
    instructions:'Trace one concrete action from entry point through state, transports, validation, storage and response. Include file paths and symbol names, ownership of data, failure paths and test seams. Draw a short sequence diagram in text. Mark unknown call edges and avoid guessing behavior from file names.'
  },
  {
    name:'design-review', description:'Compare an interface with a reference and check interaction states.',
    instructions:'Map reference and current UI at matching sizes. Compare spacing, alignment, visual hierarchy, line wrapping, theme contrast and active states. Check empty, loading, error, long content and narrow widths. Identify the owning component and design tokens before edits. Verify the changed view at two sizes where available. State when visual evidence is unavailable.'
  },
  {
    name:'accessibility', description:'Check keyboard navigation, names, focus and reduced motion.',
    instructions:'Follow the core task with a keyboard. Check accessible names, roles, states, focus order, dialog return focus, error announcements and motion preferences. Prefer native elements. Add behavior tests using role and name, including escape and cancellation. Report checks that still require a screen reader.'
  },
  {
    name:'test-plan', description:'Turn acceptance criteria into practical tests.',
    instructions:'Build a matrix of requirements, inputs, expected outcomes and failures. Include persistence, duplicate submits, interrupted streams and independent users where relevant. Pick the lowest reliable test layer per case. Keep external calls deterministic with test doubles and assert observable outcomes. Flag gaps that require live infrastructure.'
  },
  {
    name:'api-contract', description:'Align client types, server validation and error handling.',
    instructions:'Trace request and response fields across the client, transport and service. Check missing and unknown fields, account ownership, error responses, pagination and retry behavior. Maintain compatibility for existing clients. Include sanitized examples and contract tests for success and representative failures. Never include credentials in examples.'
  },
  {
    name:'performance', description:'Find bottlenecks and compare before and after measurements.',
    instructions:'Define a reproducible workload, record a baseline and separate cold start from steady state. Inspect rendering, I/O, query counts and memory lifetime as relevant. Change one bottleneck at a time. Repeat the workload and report actual measurements with environment, sample size and trade-offs. Never invent timings.'
  },
  {
    name:'migration', description:'Plan a reversible data or configuration change.',
    instructions:'Inventory readers, writers, old formats and compatibility windows. Design an idempotent migration and verification queries using disposable data. Cover interrupted runs, retry, rollback and a deployment order that keeps old clients working. Do not run changes on a live database.'
  },
  {
    name:'release-check', description:'Verify packaging, smoke tests and release readiness.',
    instructions:'Read the project release process. Check version consistency, required configuration names, clean build inputs, packaging, checksums and platform-specific smoke tests using a disposable profile. Separate simulated dependencies from live services. List blockers and recovery steps. Do not publish, sign or deploy from this check.'
  },
  {
    name:'write-docs', description:'Document a working feature with verified examples.',
    instructions:'Identify the intended reader and their first successful outcome. Verify command names, configuration and defaults from source. Give a short runnable example with expected output, common failures and recovery. Use placeholders for secrets. Flag any commands that were not executed.'
  },
  {
    name:'parallel-plan', description:'Split a complex task into independent work and integration checks.',
    instructions:'Identify critical dependencies and define independent investigations with explicit deliverables, evidence and stopping conditions. Use available helpers only for independent work within the configured cap. Resolve conflicting findings against source. Keep writes with the coordinator and finish with a cross-component acceptance check. Report incomplete investigations.'
  }
].map(skill=>({...skill,path:'builtin:'+skill.name}))
