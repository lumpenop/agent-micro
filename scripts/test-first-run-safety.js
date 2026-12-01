const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { CodexBridge } = require('../src/providers/codex-bridge');
const settings = require('../src/codex-settings');
const mac = require('../src/platform');

(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-micro-first-run-'));
  const project = path.join(temp, 'project');
  fs.mkdirSync(project);
  const cli = path.join(temp, 'fake-codex');
  fs.writeFileSync(cli, '#!/bin/sh\nif [ "$1" = login ] && [ "$2" = status ]; then echo "Logged in using ChatGPT"; exit 0; fi\nexit 1\n');
  fs.chmodSync(cli, 0o700);
  const originalLoad = settings.load;
  const originalWindow = mac.ensureCodexCliWindow;
  const originalCwd = mac.getCliSlotWorkingDirectory;
  const originalRollout = mac.getCliSlotRolloutPath;
  const config = { ...settings.DEFAULTS, working_directory: project, agent_slots: settings.defaultAgentSlots() };
  settings.load = () => config;
  mac.getCliSlotWorkingDirectory = async () => '';
  mac.getCliSlotRolloutPath = async () => '';
  let opens = 0;
  try {
    assert.equal(settings.validateWorkingDirectory(project), true);
    assert.throws(() => settings.validateWorkingDirectory('relative/path'), /absolute/);
    assert.throws(() => settings.validateWorkingDirectory(path.join(temp, 'missing')), /unavailable/);
    assert.throws(() => settings.validateWorkingDirectory(cli), /unavailable/);

    const missing = new CodexBridge({ findCodex: () => null });
    mac.ensureCodexCliWindow = async () => { opens += 1; return { ok: true, slot: 0 }; };
    const missingResult = await missing.select(0);
    assert.equal(missingResult.ok, false);
    assert.equal(missingResult.reason, 'missing');
    assert.equal(missing.agents[0].status, 'off');
    assert.equal(opens, 0, 'missing CLI must not open a terminal');

    const bridge = new CodexBridge({ findCodex: () => cli });
    assert.equal((await bridge.checkLogin()).loggedIn, true, 'fake CLI login status must be usable');
    fs.chmodSync(cli, 0o600);
    const unexecutable = await bridge.select(0);
    assert.equal(unexecutable.reason, 'cli-permission');
    assert.equal(opens, 0);
    fs.chmodSync(cli, 0o700);
    mac.ensureCodexCliWindow = async () => { opens += 1; return { ok: false, error: 'Accessibility permission denied' }; };
    const denied = await bridge.select(0);
    assert.equal(denied.ok, false);
    assert.match(denied.error, /permission denied/);
    assert.equal(bridge.agents[0].status, 'off');

    config.working_directory = path.join(temp, 'removed-project');
    const invalid = await bridge.select(0);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.reason, 'invalid-project');
    assert.equal(opens, 1, 'invalid folder must fail before terminal automation');
    assert.equal(bridge.agents[0].status, 'off');

    config.working_directory = project;
    mac.ensureCodexCliWindow = async () => {
      opens += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { ok: true, slot: 0, opened: true, mode: 'window' };
    };
    const [first, second] = await Promise.all([bridge.select(0), bridge.select(0)]);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(opens, 2, 'two concurrent starts must open only one terminal');
    assert.equal(bridge.agents[0].status, 'idle');
    assert.equal(bridge.agents[0].cwd, project);

    // Exercise the registered IPC folder picker with a canceled dialog.
    const mainSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
    const pickerStart = mainSource.indexOf("ipcMain.handle('codexSettings:chooseWorkingDirectory'");
    const pickerEnd = mainSource.indexOf('\nfunction rulesWorkingDirectory', pickerStart);
    assert.ok(pickerStart >= 0 && pickerEnd > pickerStart);
    let picker;
    let dialogResult = { canceled: true, filePaths: [] };
    vm.runInNewContext(mainSource.slice(pickerStart, pickerEnd), {
      ipcMain: { handle: (_name, callback) => { picker = callback; } },
      trialLocked: () => false,
      dialog: { showOpenDialog: async () => {
        if (dialogResult instanceof Error) throw dialogResult;
        return dialogResult;
      } },
      mainWindow: {},
      i18n: { t: () => 'Choose' },
      padPrefs: { getLocale: () => 'en' },
      codexSettings: settings,
    });
    assert.equal((await picker()).canceled, true);
    dialogResult = { canceled: false, filePaths: [path.join(temp, 'missing')] };
    assert.equal((await picker()).ok, false, 'deleted folder must not be selected');
    dialogResult = { canceled: false, filePaths: [project] };
    assert.equal((await picker()).path, project);
    dialogResult = new Error('permission denied');
    assert.equal((await picker()).ok, false, 'dialog permission failure must return an error');

    const appSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.mjs'), 'utf8');
    const folderAt = appSource.indexOf("document.getElementById('onboarding-folder-btn')?.addEventListener");
    const folderEnd = appSource.indexOf("\ndocument.getElementById('onboarding-github-btn')", folderAt);
    assert.ok(folderAt >= 0 && folderEnd > folderAt);
    let chooseFolder;
    let saves = 0;
    let folderFeedback = '';
    const folderUi = {
      document: { getElementById: () => ({ addEventListener: (_event, callback) => { chooseFolder = callback; } }) },
      state: { connected: true },
      onboardingDirectory: '',
      api: {
        chooseCodexWorkingDirectory: async () => ({ ok: false, canceled: true }),
        getCodexSettings: async () => ({ settings: config }),
        saveCodexSettings: async () => { saves += 1; return { ok: true }; },
      },
      flashAction: (message) => { folderFeedback = message; },
      updateOnboardingUI: () => {},
      t: (key) => key,
    };
    vm.runInNewContext(appSource.slice(folderAt, folderEnd), folderUi);
    await chooseFolder();
    assert.equal(saves, 0, 'canceled picker must not write settings');
    folderUi.api.chooseCodexWorkingDirectory = async () => ({ ok: false, error: 'permission denied' });
    await chooseFolder();
    assert.equal(folderFeedback, 'permission denied');

    // Exercise the actual renderer start callback: retry remains possible after failure.
    const startAt = appSource.indexOf("document.getElementById('onboarding-start-btn')?.addEventListener");
    const endAt = appSource.indexOf('\nstate.provider =', startAt);
    assert.ok(startAt >= 0 && endAt > startAt);
    let start;
    let calls = 0;
    let complete = 0;
    let release;
    const firstSelection = new Promise((resolve) => { release = resolve; });
    const ui = {
      document: { getElementById: () => ({ addEventListener: (_event, callback) => { start = callback; } }) },
      onboardingStartBusy: false,
      onboardingGitHubStatus: { connected: false },
      onboardingGitHubSkipped: true,
      onboardingDirectory: project,
      state: { connected: true },
      api: { select: async () => { calls += 1; return firstSelection; } },
      updateOnboardingUI: () => {},
      flashAction: () => {},
      t: (key) => key,
      localStorage: { setItem: () => { complete += 1; } },
      ONBOARDING_KEY: 'test',
      hideLoginGate: () => {},
    };
    vm.runInNewContext(appSource.slice(startAt, endAt), ui);
    const firstStart = start();
    const duplicate = start();
    release({ ok: false, canceled: true });
    await Promise.all([firstStart, duplicate]);
    assert.equal(calls, 1);
    assert.equal(complete, 0, 'canceled start must leave onboarding open');
    ui.api.select = async () => { calls += 1; return { ok: true }; };
    await start();
    assert.equal(calls, 2);
    assert.equal(complete, 1, 'retry may complete onboarding');
  } finally {
    settings.load = originalLoad;
    mac.ensureCodexCliWindow = originalWindow;
    mac.getCliSlotWorkingDirectory = originalCwd;
    mac.getCliSlotRolloutPath = originalRollout;
    fs.rmSync(temp, { recursive: true, force: true });
  }
  process.stdout.write('first run CLI and project safety: ok\n');
})().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
