/**
 * 필요할 때만 그리는 렌더 스케줄러.
 * - invalidate(): 다음 프레임에 한 번 그리기 예약(이미 예약돼 있으면 무시).
 * - frame(now)가 'animate'를 돌려주면 다음 프레임도 이어서 그림(움직이는 중).
 *   'slow'면 slowMs 뒤에 한 프레임(은은한 숨쉬기 같은 느린 애니메이션), 그 밖엔 멈춤.
 * 가만히 있을 땐 rAF가 하나도 돌지 않는다.
 *
 * @param {(now: number) => ('animate'|'slow'|void)} frame
 * @param {{ raf?: Function, caf?: Function, setTimer?: Function, clearTimer?: Function, slowMs?: number }} [deps]
 */
export function createRenderScheduler(frame, deps = {}) {
  const raf = deps.raf || ((cb) => requestAnimationFrame(cb));
  const caf = deps.caf || ((id) => cancelAnimationFrame(id));
  const setTimer = deps.setTimer || ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = deps.clearTimer || ((id) => clearTimeout(id));
  const slowMs = deps.slowMs ?? 50;

  let rafId = 0;
  let slowId = 0;
  let disposed = false;
  let frames = 0;

  function run(now) {
    rafId = 0;
    if (disposed) return;
    frames += 1;
    const next = frame(now);
    if (next === 'animate') invalidate();
    else if (next === 'slow' && !rafId && !slowId) {
      slowId = setTimer(() => {
        slowId = 0;
        invalidate();
      }, slowMs);
    }
  }

  function invalidate() {
    if (disposed || rafId) return;
    if (slowId) {
      clearTimer(slowId);
      slowId = 0;
    }
    rafId = raf(run);
  }

  return {
    invalidate,
    /** 예약된 프레임이 있는지(시험·디버그용) */
    pending: () => !!(rafId || slowId),
    frames: () => frames,
    dispose() {
      disposed = true;
      if (rafId) caf(rafId);
      if (slowId) clearTimer(slowId);
      rafId = 0;
      slowId = 0;
    },
  };
}
