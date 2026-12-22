// Hard time limit of a script that drives a browser: a wait that never ends must not hold the run. SCRIPT_MS overrides it.
const MS = Number(process.env.SCRIPT_MS ?? 420000);
setTimeout(() => { console.log(`FAIL hard time limit: still running after ${MS / 1000} s`); process.exit(3); }, MS).unref();
