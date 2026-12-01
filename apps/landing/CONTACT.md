# 문의 발송 연결

수신처는 서버 코드에서 `lumpentsx@gmail.com`으로 고정됩니다. 서비스명도 서버에서 지정합니다. 방문자가 수신처나 서비스명을 조작할 수 없습니다. 회신 이메일은 Reply-To, 문의내용은 plain text 본문으로 전달합니다.

아직 실제 발송/수신은 검증하지 않았습니다. 서버 전용 환경변수 `RESEND_API_KEY`, 검증된 발신 도메인의 이메일 `CONTACT_FROM_ADDRESS`, 정확한 HTTPS 서비스 origin `CONTACT_PUBLIC_ORIGIN`, 그리고 명시적인 활성화 `CONTACT_ENABLED=true`가 필요합니다. 공개 환경변수에 키를 넣지 마세요. 키 발급/도메인 연결/서비스 가입/배포는 이 변경에 포함하지 않습니다. Resend HTTP API 규격: https://resend.com/docs/api-reference/emails/send-email

설정이 없으면 503과 ‘전송되지 않았습니다’를 반환합니다. 202는 발송 서비스의 접수 확인이며 수신함 도착 보장이 아닙니다. 실패와 시간초과는 성공으로 표시하지 않습니다. 재시도는 동일 문의 ID와 제공자의 idempotency key를 재사용합니다. 문의는 로그나 DB에 저장하지 않습니다. 접수 확인 후 입력 수정/중복 클릭을 막습니다.

서버는 same-origin, JSON 16KB 제한, 이메일 254자/문의 10~4000자, 동의, honeypot, 프로세스 내 10분당 5회 제한을 검사합니다. 속도 제한은 기본 보호이며 서버리스 다중 인스턴스 전역 제한이 아닙니다. 운영 시 신뢰하는 reverse proxy에서 전달 IP를 정규화하고 제공자/WAF의 전역 속도 제한을 별도로 연결해야 합니다. 문의 개인 정보를 담는 본문을 플랫폼 요청 로그에 수집하지 않도록 확인하세요.

정적 내보내기 웹은 `/api/contact`의 별도 서버 배포가 필요합니다. route 파일이 존재해도 정적 호스팅만으로 발송되지 않습니다. 실제 테스트는 수신처와 테스트 본문을 확인받은 뒤 진행하세요.

## Agent Micro 랜딩

문의 화면은 기존 랜딩에 추가되어 서비스명이 고정됩니다. 서버 핸들러는 `api/contact.js`, 공통 코어는 `contact-server.cjs`입니다.
Vercel Node 함수는 랜딩 루트의 `api/contact.js`를 사용합니다. 정적 Python 서버나 생성된 ASSETS worker만으로 메일을 전송할 수 없습니다. Node 함수가 실제 호스트에서 지원되는지 확인하거나 같은 origin의 `/api/contact`를 별도 서버에 연결해야 합니다. `build.js`가 문의 브라우저 자산을 dist 양쪽에 복사합니다.

로컬 통합 확인은 `npm run build` 후 `npm run contact:preview`로 `http://127.0.0.1:4173`을 열면 됩니다. 이 Node 서버는 `dist`의 공개 랜딩 자산과 `/api/contact`를 같은 origin에서 제공하며 기본 설정에서는 문의가 503으로 실패합니다. `CONTACT_PREVIEW_PORT`로 포트를 바꿀 수 있습니다. `node --test tests/contact-preview.test.cjs`는 외부 발송을 mock으로 검사합니다. 기존 `npm run preview`는 정적 전용 미리보기입니다.

현재 `.openai/hosting.json`은 Sites 프로젝트를 가리키고 `build.js`는 정적 ASSETS worker를 생성합니다. 이 worker에는 문의 API가 없으므로 현재 Sites 배포에서 발송되었다고 가정할 수 없습니다. 운영 연결 예시는 Sites 런타임에 서버 전용 secret과 POST route 지원을 확인한 후 `POST /api/contact`를 안전한 Node/Worker handler로 연결하는 것입니다. 정적 페이지 fallback이 API 응답을 대신하면 안 됩니다. 저장소의 Vercel adapter는 다른 호스트용 준비 코드이며 현재 Sites 배포 경로를 변경하지 않았습니다.
