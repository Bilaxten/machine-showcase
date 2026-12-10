// Playwright's Firefox on macOS keeps its app data in ~/Library/Application Support/Firefox even with -profile,
// and some sandboxes deny that folder (Firefox ignores $HOME there: it asks the system for the home folder).
// This makes a copy-on-write clone of the Nightly.app once, with an application.ini under browser/ whose
// `Profile=` points the app-data folder at another name (Firefox reads it when started with `-app <ini>`).
// Firefox honours -app only as the FIRST argument and Playwright puts its own flags first, so the returned
// executable is a small wrapper that execs the clone with `-app <ini>` in front (same pid).
// Other platforms: Playwright's own executable, unchanged.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function firefoxApp(exe, profileName = 'PlaywrightShowcase') {
  const at = exe.indexOf('.app/');
  if (process.platform !== 'darwin' || at < 0) return exe;
  const app = exe.slice(0, at + 4);
  const build = app.split('/').find((s) => /^firefox-\d+$/.test(s)) ?? 'firefox';
  const dir = join(tmpdir(), `pw-${build}`);
  const clone = join(dir, 'Nightly.app');
  const ini = join(clone, 'Contents/Resources/browser/application.ini');
  if (!existsSync(clone)) {
    const part = join(tmpdir(), `pw-${build}-${process.pid}`);
    execFileSync('mkdir', ['-p', part]);
    execFileSync('cp', ['-cR', app, join(part, 'Nightly.app')]); // APFS clone: instant, no extra disk
    if (!existsSync(dir)) renameSync(part, dir); // another run may have made it meanwhile: then use theirs
  }
  const want = readFileSync(join(clone, 'Contents/Resources/application.ini'), 'utf8').replace(/^\[App\]$/m, `[App]\nProfile=${profileName}`);
  if (!existsSync(ini) || readFileSync(ini, 'utf8') !== want) writeFileSync(ini, want);
  const wrapper = join(dir, 'firefox-app.sh');
  const script = `#!/bin/sh\nexec '${join(clone, exe.slice(at + 5))}' -app '${ini}' "$@"\n`;
  if (!existsSync(wrapper) || readFileSync(wrapper, 'utf8') !== script) { writeFileSync(wrapper, script); chmodSync(wrapper, 0o755); }
  return wrapper;
}
