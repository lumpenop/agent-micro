(() => {
  const panel = document.querySelector('[data-contact-service]');
  if (!panel) return;
  const form = panel.querySelector('form');
  const status = form.querySelector('.contact-status');
  const button = form.querySelector('button[type="submit"]');
  let busy = false;
  let accepted = false;
  let requestId;
  let fingerprint;
  const emailPattern = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || accepted || !form.reportValidity()) return;
    const email = form.elements.email.value;
    const message = form.elements.message.value;
    if (email.length > 254 || !emailPattern.test(email) || /[\r\n\x00-\x20\x7f]/.test(email)) {
      status.textContent = '답변받을 이메일 주소를 확인해 주세요.';
      form.elements.email.focus(); return;
    }
    if (message.trim().length < 10 || message.length > 4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message)) {
      status.textContent = '문의 내용은 10~4,000자로 입력해 주세요.';
      form.elements.message.focus(); return;
    }
    const nextFingerprint = JSON.stringify([email, message]);
    if (!requestId || fingerprint !== nextFingerprint) {
      if (!globalThis.crypto?.randomUUID) { status.textContent = '보안 연결(HTTPS)에서 문의 화면을 열어 주세요. 전송되지 않았습니다.'; return; }
      requestId = crypto.randomUUID(); fingerprint = nextFingerprint;
    }
    busy = true;
    for (const control of form.elements) control.disabled = true;
    button.textContent = '전송 중…';
    form.setAttribute('aria-busy', 'true');
    status.textContent = '문의 전송을 확인하고 있습니다.';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ email, message, consent: form.elements.consent.checked, website: form.elements.website.value, requestId }),
      });
      let data;
      try { data = await response.json(); } catch { data = null; }
      if (response.status === 202 && typeof data?.message === 'string') {
        accepted = true;
        status.textContent = data.message;
        for (const control of form.elements) control.disabled = true;
        button.textContent = '문의 접수됨';
      } else {
        const knownStatus = [400, 403, 409, 413, 415, 429, 502, 503].includes(response.status);
        status.textContent = knownStatus && typeof data?.message === 'string' ? data.message : '문의 발송 연결을 확인하지 못했습니다. 전송 성공이 확인되지 않았습니다. 잠시 후 다시 시도해 주세요.';
      }
    } catch {
      status.textContent = '발송 결과를 확인하지 못했습니다. 같은 내용으로 재시도할 수 있습니다.';
    } finally {
      clearTimeout(timer); busy = false; form.removeAttribute('aria-busy');
      if (!accepted) { for (const control of form.elements) control.disabled = false; button.textContent = '문의 전송'; }
    }
  });
})();
