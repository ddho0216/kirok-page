<p align="center"><img src="brand/logo.png" alt="kirok page" width="360" /></p>

<p align="center">아침에 마음을 정하고, 밤에 하루를 닫는 기록장</p>

<p align="center"><a href="https://kirok-page.vercel.app">kirok-page.vercel.app</a></p>

<p align="center">
  <img src="docs/screenshots/home-desktop.png" alt="홈 화면 (컴퓨터)" width="720" />
</p>
<p align="center">
  <img src="docs/screenshots/home-mobile.png" alt="홈 화면 (폰)" width="240" />
  <img src="docs/screenshots/evening-mobile.png" alt="저녁 기록 (폰)" width="240" />
</p>

## 무엇을 하나요

| 화면 | 내용 |
|---|---|
| 오늘 | 디데이, 이번 주, 아침 기록·마무리 기록 바로가기, 오늘 할 일(아침에 적은 일을 바로 체크), 최근 4주 흔적(반짝이), 한 해 목표, 오늘 공부(했는지 체크, 최근 2주, 연속 일수), 달력과 일정, 1년 채움 |
| 아침 기록 | 명상 타이머 → 즐거운 기억과 그 이유 → 오늘 할 일과 챙겨 먹을 것 → 칭찬하기(오늘 칭찬하고 싶은 사람의 이름과 이유, 하루 최소 한 명) → 어제 마무리 다시 보기 |
| 공부 | 메뉴의 '공부'를 누르면 공부용 Claude 아티팩트가 새 창으로 열림 |
| 아침 기록 탭 · 마무리 기록 탭 | 지금까지 마친 기록 모아보기: 연속·이번 달·전체 횟수, 한 날을 표시한 달력, 날짜별로 마친 시간과 칭찬한 사람 등. 누르면 그날 적은 내용 전체 |
| 마무리 기록(저녁) | 좋았던 것 → 돌아보기(아침에 정한 일을 했는지) → 감사일기 → 내일의 나에게 |
| 설정 | 계정, 비밀번호 바꾸기, 회원 관리(관리자), 챙겨 먹을 것 편집, 백업 내보내기·가져오기 |

- **로그인한 사람만** 기록 화면을 볼 수 있습니다. 로그인 전에는 첫 화면만 보입니다.
- 같은 아이디로 로그인하면 폰과 컴퓨터의 기록이 이어집니다. 쓰는 동안은 기기에 먼저 저장하고, 바뀐 것만 서버에 올립니다.
- 가입하려면 관리자의 승인이나 관리자가 만든 일회용 가입 코드가 필요합니다.

<p align="center"><img src="docs/screenshots/landing.png" alt="로그인 전 첫 화면" width="560" /></p>

## 구조

빌드 단계가 없는 정적 사이트와 Vercel 서버 함수로 되어 있습니다. 외부 라이브러리를 쓰지 않습니다.

```
index.html        화면 뼈대, 첫 화면
style.css         디자인 (숯색 + 세이지 한 색)
app.js            기록 화면, 저장(localStorage), 라우팅
cloud.js          로그인, 가입, 동기화, 관리자 화면
api/
  _lib.js         데이터베이스 연결, 비밀번호 해시, 세션, 횟수 제한 (함수로 배포되지 않음)
  auth.js         로그인 상태, 로그인, 가입, 로그아웃, 비밀번호 변경
  data.js         기록 받기(바뀐 것만), 올리기
  admin.js        가입 코드 만들기, 승인, 거절, 회원 삭제 (관리자만)
brand/            로고, 아이콘, 로고 생성기(logo.html)
vercel.json       보안 헤더 (CSP 등)
tests/            로컬 시험 서버와 브라우저 시험 (배포되지 않음)
docs/             README용 화면 사진, 디자인 시안 기록 (배포되지 않음)
```

데이터베이스는 [Upstash Redis](https://upstash.com)를 Vercel Marketplace로 연결해서 씁니다. 사람마다 자기 기록만 읽고 쓸 수 있습니다.

## 배포 설정

GitHub `main`에 올리면 Vercel이 자동으로 배포합니다. 처음 한 번만 아래를 해 두면 됩니다.

1. **데이터베이스 연결**: Vercel 프로젝트 → Storage → Create Database → **Upstash** → Redis → 이 프로젝트에 연결.
   `KV_REST_API_URL`, `KV_REST_API_TOKEN` 환경 변수가 자동으로 들어갑니다. (다른 업체의 "Redis"는 쓰지 않습니다.)
2. **관리자 코드**: 프로젝트 → Environment Variables에 `SETUP_CODE`를 추가합니다. 12자 이상, 아무도 못 맞힐 문구로 정하고 아무에게도 알려주지 마세요.
3. **다시 배포**한 뒤, 사이트에서 가입할 때 가입 코드 칸에 `SETUP_CODE`를 넣으면 관리자 계정이 됩니다. 관리자가 생긴 뒤에는 이 코드가 더 통하지 않습니다.
4. 다른 사람은 설정 → 회원 관리에서 만든 **일회용 가입 코드**(7일 유효)로 바로 가입하거나, 코드 없이 가입 신청한 뒤 **승인**을 받습니다.

### 비밀번호를 잊었을 때

- **회원**: 관리자가 설정 → 회원 관리에서 "비밀번호 초기화"를 누르면 임시 비밀번호가 한 번 보입니다. 그 사람의 모든 기기 로그인이 풀리고, 임시 비밀번호로 로그인한 뒤 설정에서 바꾸면 됩니다.
- **관리자**: 로그인 창 → "비밀번호를 잊었어요" → "관리자 비밀번호 되찾기"에서 아이디, `SETUP_CODE`, 새 비밀번호를 넣습니다. 다른 기기의 로그인은 모두 풀립니다. 한 주소에서 한 시간에 5번까지만 시도할 수 있습니다.
- `SETUP_CODE`도 기억나지 않으면 Vercel에서 값을 새로 바꾸고 다시 배포하면 됩니다.

데이터베이스가 연결되지 않은 상태에서는 로그인 없이 그 기기 안에서만 기록이 저장됩니다.

## 보안

- 비밀번호는 scrypt 해시로만 저장합니다. 없는 아이디로 로그인해도 걸리는 시간이 같도록 맞춰 둡니다.
- 로그인 쿠키는 `HttpOnly`, `Secure`, `SameSite=Strict`, `/api` 경로 전용입니다. 페이지 스크립트가 읽을 수 없습니다.
- "로그인 유지"를 끄면 브라우저를 닫을 때 로그인이 풀리고, 그 기기의 기록 사본도 닫으면 사라지는 저장소에만 둡니다.
- 로그아웃하면 그 브라우저에 남은 기록을 지웁니다. 다른 사람이 쓰던 기기에서 로그인해도 그 사람의 기록이 내 계정에 섞이지 않습니다.
- 비밀번호를 바꾸면 다른 기기의 로그인이 모두 풀립니다.
- 다른 사이트에서 보낸 요청은 거절합니다(전용 헤더, Origin 확인, JSON만 받음).
- 로그인, 가입, 가입 코드, 저장, 관리자 요청에 횟수 제한이 있습니다.
- `vercel.json`에서 CSP, 프레임 금지, HSTS 같은 보안 헤더를 겁니다.

## 로컬에서 돌려 보기

Node 20 이상이 필요합니다.

```bash
npm run dev
```

`http://localhost:8124`에서 열립니다. 가짜 데이터베이스를 메모리에 띄우고, 관리자 코드는 `my-very-secret-setup`입니다. 끄면 데이터가 사라집니다.

시험에는 [Playwright](https://playwright.dev)와 Chromium이 필요합니다.

```bash
npm i --no-save playwright && npx playwright install chromium
```

```bash
npm test
```

시험 파일마다 빈 데이터베이스로 서버를 새로 띄워서 돌립니다.
- `tests/site.test.cjs` (37개): 가입·승인·초대 코드, 쿠키 속성, 기기 간 동기화, 무차별 대입 차단, 회원 삭제, 로그아웃
- `tests/gate.test.cjs` (17개): 로그인 전 첫 화면, 오프라인, 세션 만료, 남의 기기 기록 섞임 방지
- `tests/recover.test.cjs` (21개): 관리자 비밀번호 되찾기, 회원 비밀번호 초기화, 되찾기 마구 시도 차단
- `tests/log.test.cjs`: 아침·마무리 기록 모아보기(달력, 시간, 자세히), 홈 이름, 공부 체크
- `tests/ritual.test.cjs`: 아침 칭찬하기 단계, 홈에서 할 일 바로 체크(새로고침·다른 기기에도 유지), 공부 탭 링크

## 디자인 기록

- 지금 디자인은 [`docs/design/moods.html`](docs/design/moods.html)의 다섯 시안 중 **2 새벽**입니다.
- 로고는 [`brand/logo.html`](brand/logo.html)로 만듭니다. IM Fell English 글꼴을 픽셀 가장자리로 다듬고 네 갈래 반짝이를 붙였습니다.

| 1 종이 | 2 새벽 (선택) | 3 콘크리트 | 4 필름 | 5 픽셀 진 |
|---|---|---|---|---|
| <img src="docs/design/mood-1.png" width="150" /> | <img src="docs/design/mood-2.png" width="150" /> | <img src="docs/design/mood-3.png" width="150" /> | <img src="docs/design/mood-4.png" width="150" /> | <img src="docs/design/mood-5.png" width="150" /> |
