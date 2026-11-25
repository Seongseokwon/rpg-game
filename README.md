# 여신의 샘

세로 모드 방치형 RPG 게임. Vite로 빌드하고 이미지·스크립트는 별도 파일로 제공됩니다. 기존 단일 HTML 빌드는 회귀 검사와 오프라인 확인용으로 유지합니다.

## Vite 개발 및 배포

Node.js 20.19 이상 또는 22.12 이상을 사용합니다. `npm ci`로 의존성을 설치한 뒤, `.env.example`을 `.env`로 복사하고 Supabase 프로젝트 URL과 공개 키를 설정합니다. 서비스 역할 키는 넣지 마세요.

```bash
npm ci
cp .env.example .env
npm run dev
npm run build
npm run preview
```

Vercel에는 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`를 Production과 Preview 환경에 설정합니다. `vercel.json`이 `npm run build`를 실행하며 결과는 `dist/`에 생성됩니다. main에 머지하면 운영(`https://pink-island-eight.vercel.app`)에 자동 배포됩니다.

로그인이 동작하려면 Supabase 대시보드의 Authentication → URL Configuration에서 **Site URL**을 운영 주소로, **Redirect URLs**에 `https://pink-island-eight.vercel.app/**`를 넣어야 합니다. 빠져 있으면 Google 로그인 후 `localhost:3000`으로 돌아갑니다. 이 `/**` 항목이 이메일 가입 확인 링크와 비밀번호 재설정 링크(`/?auth=recovery`)도 함께 허용합니다. 로컬(`http://localhost:5173/**`)이나 Preview 주소에서 로그인과 저장을 시험하려면 그 주소도 Redirect URLs와 Edge Function의 `GAME_ALLOWED_ORIGIN`에 추가합니다. 서버 쪽(마이그레이션, Edge Function) 배포 방법은 [supabase/README.md](supabase/README.md)를 보세요.

시작 화면의 로그인 수단은 이메일·비밀번호(가입, 로그인, 비밀번호 재설정), Google, 게스트, 기기에서 계속입니다. 이메일 로그인은 대시보드에서 **Email 공급자를 켜야** 동작합니다. 코드만으로는 열리지 않습니다. 비밀번호 최소 길이(8자), 이메일 인증, 메일 발송(SMTP) 설정은 [supabase/README.md](supabase/README.md)의 '이메일·비밀번호 로그인'을 보세요.

`python3 src/pack.py`는 기존 자동 검사 및 단일 HTML을 위한 별도 경로이며 Vercel 빌드에는 사용하지 않습니다.

## 버전과 업데이트 (#37)

앱 버전은 `package.json`의 `version`(SemVer `major.minor.patch`) 하나가 기준입니다. Vite 빌드와 `pack.py`가 이 값을 게임(`window.__APP_VERSION`, 설정 화면에 표시)과 사이트 루트의 `version.json`에 함께 넣습니다. 저장 형식 버전 `SAVE_VER`(`src/game.js`)는 별개의 정수이며 서로 바꿔 쓰지 않습니다.

| 올릴 자리 | 언제 | 함께 할 일 |
|---|---|---|
| major (`2.0.0`) | 저장 형식이 바뀌거나 옛 클라이언트와 호환되지 않을 때, 대규모 업데이트 | 항상 강제 업데이트로 처리됩니다. 저장 형식이 바뀌면 `SAVE_VER`와 `src/rules.js`의 `MIN_CLIENT_VERSION`도 올립니다. |
| minor (`1.3.0`) | 호환되는 새 콘텐츠·기능 | 없음 |
| patch (`1.2.4`) | 버그 수정 | 심각한 오류면 `src/rules.js`의 `FORCE_UPDATE`를 `true`로, 다음 배포에서 다시 `false`로 |

- 배포할 때마다 `version.json`(`{version, forceUpdate, minClientVersion}`)이 함께 올라갑니다. 게임은 시작할 때, 백그라운드에서 돌아올 때, 화면이 켜진 동안 5분마다 캐시 없이 확인합니다. 확인에 실패하면 조용히 넘어가고 연결이 돌아오면 다시 확인합니다.
- 강제 업데이트(`forceUpdate` 또는 major 상승, 최저 버전 미만): 게임 안 알림을 띄우고, 보스·던전 전투나 웨이브, 소환·강화·성급 연출이 끝난 뒤 로컬 저장과(로그인 시) 서버 저장이 성공해야만 새로고침합니다. 실패하면 새로고침하지 않고 다시 시도 버튼을 보여 줍니다.
- 그 밖의 업데이트: 열린 탭의 플레이를 끊지 않습니다. 다음 방문이나 직접 새로고침, 또는 백그라운드에서 돌아온 뒤 저장이 성공하면 조용히 반영합니다.
- 서버(`save` 함수)는 `MIN_CLIENT_VERSION`보다 낮은 앱의 저장을 `426 CLIENT_VERSION_UNSUPPORTED`로 거절하고, 게임은 업데이트 알림을 띄운 뒤 업로드를 멈춥니다. 거절된 진행은 기기 대기열에 남아 새 버전이 올립니다. `MIN_CLIENT_VERSION`을 바꾸면 Edge Function을 다시 배포해야 합니다.
- 캐시: `vercel.json`이 `index.html`과 `version.json`은 `no-cache`/`no-store`로, 해시가 붙은 `assets/`는 1년 캐시로 보냅니다. 서비스 워커는 쓰지 않습니다.

## 폴더 구조

```
rpg-game/
├── src/
│   ├── rules.js         # 데이터와 능력치·전투력·몬스터·닉네임 규칙 (게임과 서버가 함께 씀)
│   ├── balance.mjs      # 기획서 §13 밸런스 표 계산 (Node 전용, npm run balance)
│   ├── game.js          # 게임 로직과 화면
│   ├── game.css         # 스타일
│   ├── shell.html       # HTML 템플릿
│   ├── art-map.json     # 아트 키 → art/ 파일 이름
│   ├── vite-main.js     # Vite 진입점 (클라우드 빌드)
│   ├── cloud-*.js/.mjs  # 로그인 화면, 클라우드 저장·동기화, 랭킹 API
│   ├── pack.py          # 단일 HTML 빌드 (검사·오프라인용)
│   └── check-*.py       # Playwright 자동 검사
├── supabase/            # 마이그레이션, Edge Function `save`, 서버 테스트
├── tests/               # Node 단위 테스트 (클라우드, 규칙)
├── art/                 # 게임 아트 (스프라이트, 배경, UI)
├── docs/                # 기획서, 강화 수치표
├── index.html           # pack.py 빌드 결과
└── README.md
```

## 시작하기

### 1. Python 3 설치

**Windows**:
- [python.org](https://www.python.org/downloads/)에서 설치 프로그램 다운로드 및 실행
- 설치 시 "Add Python to PATH" 체크

**macOS**:
```bash
# Homebrew로 설치 (권장)
brew install python3

# 또는 python.org에서 설치 프로그램 다운로드
```

**Linux**: 대부분의 배포판에 기본 포함 (`python3`)

### 2. 저장소 클론 및 브랜치 전환

```bash
# 클론
git clone https://github.com/Seongseokwon/rpg-game.git
cd rpg-game

# 기능 작업은 main에서 새 브랜치를 만들어 PR로 올립니다
git checkout -b feature/my-change
```

### 3. 빌드

**Windows (PowerShell)**:
```powershell
python src/pack.py
```

**macOS / Linux (Terminal)**:
```bash
python3 src/pack.py
```

빌드 스크립트는 `src/rules.js`, `src/game.js`, `src/game.css`, `src/shell.html`과 `src/art-map.json`에 적힌 아트를 하나의 `index.html` 파일로 묶습니다. 주소 끝에 `?test`를 붙이면 테스트 재화와 개발자 콘솔 명령(`__gs`)을 쓸 수 있습니다. encoding='utf-8' 처리로 한국어 Windows(기본 cp949)에서도 정상 작동합니다.

### 4. 게임 플레이

Chrome 브라우저에서 `index.html`을 열어서 플레이하세요.

**Windows (PowerShell)**:
```powershell
start index.html
```

**macOS (Terminal)**:
```bash
open index.html
```

**Linux (Terminal)**:
```bash
xdg-open index.html
```

## 테스트 실행

### Playwright 설치 (최초 1회)

**Windows (PowerShell)**:
```powershell
pip install playwright
playwright install chromium
```

**macOS / Linux (Terminal)**:
```bash
pip3 install playwright
playwright install chromium
```

### 모든 테스트 실행

**Windows (PowerShell)**:
```powershell
python src/check-agreed.py
python src/check-dungeon.py
python src/check-enhance.py
python src/check-fixes.py
python src/check-gacha.py
python src/check-idle.py
python src/check-missions.py
python src/check-relayout.py
python src/check-summon.py
python src/check-train.py
python src/check-update.py
python src/check-vite.py
python src/check-cloud-email.py
```

**macOS / Linux (Terminal)**:
```bash
python3 src/check-agreed.py
python3 src/check-dungeon.py
python3 src/check-enhance.py
python3 src/check-fixes.py
python3 src/check-gacha.py
python3 src/check-idle.py
python3 src/check-missions.py
python3 src/check-relayout.py
python3 src/check-summon.py
python3 src/check-train.py
python3 src/check-update.py
python3 src/check-vite.py
python3 src/check-cloud-email.py
```

**테스트 범위**: 13개 검사가 전투, 강화(확률 10만 회 시뮬레이션), 소환, 던전, 훈련, 미션, 오프라인 보상, 반응형 레이아웃, UI 버그 수정을 검증합니다. `check-vite.py`는 Vite 클라우드 빌드를 만들어 로그인, 클라우드 저장, 랭킹, 서버 시각 처리, 계정 삭제를 가짜 서버로 확인합니다. `check-update.py`는 버전 확인, 조용한 업데이트, 강제 업데이트(연출·전투 대기, 저장 성공 후에만 새로고침), 서버의 옛 클라이언트 거절, 캐시 헤더를 확인합니다. `check-cloud-email.py`는 이메일 가입·로그인·오류 문구·비밀번호 재설정, 게스트 계정의 이메일 연결, 기기 진행 이관과 충돌 대화를 가짜 인증으로 확인합니다. `index.html`이 아닌 다른 빌드를 검사하려면 `--index`를 쓰고, Chrome 경로가 다르면 `CHROME` 환경변수로 지정합니다.

Node 테스트는 `npm run test:cloud`(클라우드 동기화, 저장 서버), `npm run test:rules`(능력치·전투력·닉네임 규칙), `npm run test:balance`(기획서 §13 밸런스)입니다. GitHub Actions가 PR마다 세 테스트와 Playwright 검사를 돌립니다.

`npm run balance`는 기획서 §13의 성장 시나리오 9개에 대해 몬스터 수치, 전투력, 웨이브·보스 처치 예상 시간을 기획서 값과 나란히 표로 보여 줍니다. 계산 모델은 `src/balance.mjs` 첫머리에 있습니다. 수치를 일부러 바꿨다면 `npm run balance -- --write`로 `tests/balance.snapshot.json`을 다시 만들고, PR에서 그 차이를 함께 검토합니다.

## 새 동료/스킨 아트 추가 방법

### 1. 아트 파일 준비

PNG 파일을 `art/` 폴더에 추가합니다.
- 동료 스프라이트: 투명 배경, 220px 높이 (하늘은 240px)
- 스킨 스프라이트: 기본 동료와 동일한 규격

### 2. `src/art-map.json` 수정

키와 파일 이름을 추가합니다. Vite 빌드와 `pack.py`가 모두 이 파일을 읽습니다.

```json
"newHero": "new-hero.png",
"newHeroXmas": "new-hero-xmas.png"
```

### 3. `src/rules.js` 수정

**동료 추가**: `HEROES` 객체에 추가합니다. 서버의 저장 검증과 랭킹 전투력도 이 목록을 쓰므로, 머지 후 Edge Function을 다시 배포해야 합니다([supabase/README.md](supabase/README.md)). 다시 배포하지 않으면 새 동료를 가진 저장이 서버에서 거부됩니다.

```javascript
newHero: { name:'새 영웅', role:'공격', el:'빛', skill:'스킬 이름', cd:6.5, rare:2, motion:'melee', target:'nearest', period:1.0, range:365, fly:false, concept:'한 줄 소개' },
```

**스킨 추가**: `SKINS` 배열에 추가

```javascript
// 틴트/액세서리 스킨 (기본 스프라이트 재사용)
{ id:'newHero-rare', hero:'newHero', tier:'희귀', name:'레어 스킨', atk:1, hp:0, crit:0, star:500, gold:25000, tint:'#ff0000', acc:null, image:null },

// 이미지 스킨 (별도 스프라이트)
{ id:'newHero-xmas', hero:'newHero', tier:'크리스마스', name:'크리스마스 스킨', atk:2, hp:0, crit:0, star:5000, gold:250000, tint:null, acc:null, image:'newHeroXmas' },
```

**스프라이트 좌우 반전**: 필요하면 `src/game.js`의 `SPRITE_FLIP` 객체에 추가

```javascript
const SPRITE_FLIP = {
  roro: true,
  newHero: false,  // 오른쪽을 보면 false, 왼쪽을 보면 true
};
```

### 4. 빌드 및 테스트

```bash
python3 src/pack.py
# 브라우저에서 index.html 열어서 확인
```

## 이슈 작성

버그, 기능 개선, 새 기능, 기획과 밸런스, 아트와 UI는 GitHub 이슈 양식으로 작성하면 됩니다. 작성 방법과 Codex, Claude 호출 방법은 [이슈 작성 가이드](.github/ISSUE_GUIDE.md)를 참고하세요.

---

**라이선스**: 게임 로직과 아트는 프로젝트 소유자의 자산입니다. 폰트(Jua)는 OFL 라이선스를 따릅니다.
