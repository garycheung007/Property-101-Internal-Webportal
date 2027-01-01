// Runs each time Claude finishes a reply (Stop hook in .claude/settings.local.json).
// If portal code has changed more recently than the Feature Registry or the project
// state note, Claude is told to update them before finishing. Read-only: changes nothing.
const fs = require('fs');
const path = require('path');

const WATCHED = [
  'pages', 'components', 'contexts', 'constants', 'utils', 'services', 'public', '.github',
  'App.tsx', 'index.tsx', 'index.html', 'types.ts', 'firebase.ts', 'firebase.json',
  'firestore.rules', 'storage.rules', 'vite.config.ts', 'package.json',
];
const NOTES = ['feature_registry.md', 'project_state.md'];

let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { /* no input: use defaults */ }

// Already sent back once this turn: let Claude finish, so this can never loop.
if (input.stop_hook_active) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, '..', '..');

// Newest change at or under a path. Folder times are included so deletions count too.
function newest(p) {
  let st;
  try { st = fs.statSync(p); } catch { return { time: 0, file: p }; }
  let best = { time: st.mtimeMs, file: p };
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(p)) {
      const n = newest(path.join(p, name));
      if (n.time >= best.time) best = n;
    }
  }
  return best;
}

const code = WATCHED.map(w => newest(path.join(root, w)))
  .reduce((a, b) => (b.time > a.time ? b : a));

// The memory folder sits beside this conversation's transcript.
if (!input.transcript_path) process.exit(0);
const memory = path.join(path.dirname(input.transcript_path), 'memory');

const stale = NOTES.filter(n => {
  try { return fs.statSync(path.join(memory, n)).mtimeMs < code.time; } catch { return true; }
});

if (stale.length) {
  console.log(JSON.stringify({
    decision: 'block',
    reason:
      `Portal code changed (latest: ${path.relative(root, code.file)}) after these notes were last updated: ` +
      `${stale.join(', ')} in ${memory}. Update each one to match the code now. ` +
      `If a note is missing, tell Gary. If one is already accurate, say so to Gary and refresh its ` +
      `modified time without changing its content. Do not edit CLAUDE.md without Gary's approval.`,
  }));
}
