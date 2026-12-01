'use strict';

/**
 * macOS 앞 앱 변경 알림 감시.
 * osascript(JXA) 하나를 계속 띄워 NSWorkspaceDidActivateApplicationNotification을 받아
 * 앞 앱 이름을 한 줄씩 내보낸다 — 폴링 없이 앞 앱이 바뀔 때만 깨어난다(유휴 CPU 0).
 * 감시가 죽으면 onExit로 알리고, 쓰는 쪽이 느린 폴링으로 대체한다.
 */

const { spawn: nodeSpawn } = require('child_process');

const JXA_SOURCE = `
ObjC.import('AppKit');
ObjC.import('Foundation');
ObjC.import('unistd');
var parent = $.getppid();
function emit() {
  var a = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  var n = a.js ? ObjC.unwrap(a.localizedName) : '';
  var line = $.NSString.alloc.initWithUTF8String(String(n || '').replace(/\\n/g, ' ') + '\\n');
  $.NSFileHandle.fileHandleWithStandardOutput.writeData(line.dataUsingEncoding($.NSUTF8StringEncoding));
}
ObjC.registerSubclass({
  name: 'AgentMicroFrontWatch',
  methods: { 'changed:': { types: ['void', ['id']], implementation: function () { emit(); } } }
});
var w = $.AgentMicroFrontWatch.alloc.init;
$.NSWorkspace.sharedWorkspace.notificationCenter.addObserverSelectorNameObject(
  w, 'changed:', $.NSWorkspaceDidActivateApplicationNotification, $());
emit();
var rl = $.NSRunLoop.currentRunLoop;
// 5초마다 부모(앱)가 살아 있는지 확인 — 앱이 죽으면 같이 끝난다(고아 프로세스 방지)
while ($.getppid() === parent) { rl.runModeBeforeDate($.NSDefaultRunLoopMode, $.NSDate.dateWithTimeIntervalSinceNow(5)); }
`;

/**
 * @param {{ onChange: (name: string) => void, onExit?: (code: number|null) => void,
 *           spawn?: typeof nodeSpawn, platform?: string }} opts
 * @returns {{ stop: () => void, alive: () => boolean, current: () => string|null } | null}
 *          null when not supported (non-macOS) or the helper could not start.
 */
function startFrontAppWatch({ onChange, onExit, spawn = nodeSpawn, platform = process.platform } = {}) {
  if (platform !== 'darwin') return null;
  let child;
  try {
    child = spawn('osascript', ['-l', 'JavaScript', '-e', JXA_SOURCE], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
  if (!child || !child.stdout) return null;

  let alive = true;
  let stopped = false;
  let current = null;
  let buf = '';

  child.stdout.setEncoding?.('utf8');
  child.stdout.on('data', (chunk) => {
    buf += String(chunk);
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const name = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (name === current) continue; // 같은 앱 재활성은 무시
      current = name;
      try {
        onChange?.(name);
      } catch (e) {
        console.log('[front-watch] onChange', e?.message || e);
      }
    }
  });

  const finish = (code) => {
    if (!alive) return;
    alive = false;
    if (!stopped) onExit?.(code);
  };
  child.on('exit', finish);
  child.on('error', () => finish(null));
  child.unref?.();

  return {
    stop() {
      stopped = true;
      alive = false;
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    },
    alive: () => alive,
    current: () => current,
  };
}

/**
 * 패드 단축키 문맥을 다시 확인할 폴링 간격(ms). null = 폴링 안 함(이벤트로만).
 * - 패드가 안 보이면 폴링 안 함(show 이벤트가 다시 확인).
 * - 앞 앱 알림이 살아 있으면: 우리 CLI 터미널이 앞일 때만 느리게(같은 앱 안 탭 전환·Caps Lock 감지).
 * - 알림이 없으면(실패·다른 OS) 1초 폴링으로 대체(예전 200ms보다 5배 느슨).
 */
function padContextPollMs({ visible, watcherAlive, cliFrontmost, capslockMode }) {
  if (!visible) return null;
  if (!watcherAlive) return 1000;
  if (!cliFrontmost) return null;
  return capslockMode ? 300 : 1000;
}

module.exports = { startFrontAppWatch, padContextPollMs, JXA_SOURCE };
