# 여신의 샘

세로 모드 방치형 RPG 게임. Vite로 빌드하고, 이미지·스크립트는 해시가 붙은 별도 파일로 제공됩니다. 운영 주소는 `https://pink-island-eight.vercel.app`입니다.

**배포, 환경 변수, 대시보드 설정, 버전, 롤백은 [DEPLOY.md](DEPLOY.md) 한곳에 있습니다.**

## 시작하기

Node.js 20.19 이상 또는 22.12 이상이 필요합니다. 검사를 돌리려면 Python 3도 필요합니다.

```bash
git clone https://github.com/Seongseokwon/rpg-game.git
cd rpg-game
npm ci
```

기능 작업은 main에서 새 브랜치를 만들어 PR로 올립니다.

### 게임 띄우기

로그인 없이 기기 저장만 쓰는 빌드(`device`)는 설정 없이 바로 띄울 수 있습니다. 주소 끝에 `?test`를 붙이면 테스트 재화와 개발자 콘솔 명령(`__gs`)을 쓸 수 있습니다.

```bash
npm run dev -- --mode device
```

운영과 같은 `cloud` 빌드(로그인, 클라우드 저장)를 로컬에서 띄우려면 `.env.example`을 `.env`로 복사하고 공개 값 두 개를 넣습니다. 로컬 주소는 로그인 허용 주소에 넣지 않으므로, 로그인 흐름은 고정 미리보기에서 확인합니다([DEPLOY.md](DEPLOY.md) '미리보기').

```bash
cp .env.example .env
```

```bash
npm run dev
```

| 빌드 | 명령 | 로그인·클라우드 | `?test`·`__gs` | 쓰는 곳 |
|---|---|---|---|---|
| cloud | `npm run build` | 켜짐 | 제거됨 | 운영, 고정 미리보기(`preview` 브랜치) |
| device | `npm run build:device` | 없음(기기 저장) | 있음 | PR마다 생기는 임시 미리보기, Playwright 검사 |

빌드 결과(`dist/`)는 커밋하지 않습니다.

## 검사

한 명령으로 Node 테스트, 두 빌드, Playwright 검사 전체를 돌립니다. GitHub Actions도 같은 명령을 씁니다.

```bash
npm run check
```

- 일부 검사만: `npm run check -- idle train` (Node 테스트와 빌드는 항상 먼저 돕니다)
- Node 테스트만(브라우저 없이): `npm run check -- --node`
- 검사 하나를 단독으로: `python3 src/check-idle.py` (필요한 빌드를 임시 폴더에 직접 만듭니다)

장시간 실행(soak) 검사는 `npm run check`에 들어 있지 않습니다. 30분이 걸려서 매번 돌릴 수 없고, 밸런스나
루프를 건드린 뒤에만 돌리면 됩니다(GS-064, #149).

```bash
python3 src/soak.py       # 기본 2분
python3 src/soak.py 30    # 감사 문서가 요구하는 30분
```

루프가 살아 있는지, JS 힙이 끝없이 커지지 않는지, 프레임마다 쓰는 배열(피해 숫자·투사체·전리품·몬스터)이
계속 쌓이지 않는지, 가방·장비 우편·방치 상자가 저장 한계 안에 있는지, 오류가 없는지를 봅니다.

Playwright는 처음 한 번 설치합니다. Windows에서는 `pip`, `python`으로 바꿔 씁니다.

```bash
pip3 install playwright==1.55.0
```

```bash
python3 -m playwright install chromium
```

Chrome 경로가 다르면 `CHROME` 환경 변수로 지정합니다(`CHROME=playwright`는 Playwright의 Chromium). Python 실행 파일 이름이 다르면 `PYTHON`으로 지정합니다.

| 단계 | 내용 |
|---|---|
| `test:cloud` | 클라우드 동기화, 저장 서버 핸들러(랭킹 포함) |
| `test:rules` | 능력치·전투력·닉네임 규칙, 무기 품질, 서버 재화 증가 상한(`economyViolation`), `src/game-data.js` 수치표 |
| `test:balance` | 기획서 §13 밸런스 시나리오, 30일 경제 시뮬레이션 스냅숏 |
| `test:deploy` | 버전 올리기, `FORCE_UPDATE` 자동 끄기, 마이그레이션 기준선, 허용 주소 형식, 빌드 종류, Vercel 건너뛰기, `src/game/` 이어 붙이기 |
| `check-*.py` 21개 | 전투, 공격 대상 규칙(로로·전사 평타 1마리, 궁수 평타 별 등급에 따라 1·2·3마리, 마법사 평타 최대 3마리, 스킬 최대 3마리), 탭 순차 해금과 새 플레이어 안내, 강화(확률 10만 회 시뮬레이션), 장비 드롭(등급 분포 10만 회 시뮬레이션, 무기 품질, 가방·분해·우편 보관), 소환, 던전, 훈련, 미션, 오프라인 보상, 효과음과 진동, 첫 화면과 지연 이미지 로딩, 반응형 레이아웃과 모바일 탭 화면, 모바일 조작·스킨 보유 규칙, UI 버그 수정. `check-vite`, `check-cloud-start`, `check-cloud-email`, `check-cloud-restore`는 운영 빌드로 로그인·클라우드 저장·랭킹·계정 삭제·이메일 로그인·저장 기록 복구·계정 연결 안내를 가짜 서버로, `check-update`는 버전 확인과 강제 업데이트, 캐시 헤더를, `check-cloud-prep`은 저장 마이그레이션과 운영 빌드에 테스트 진입점이 없는지 확인합니다. |

검사 목록은 `scripts/check.mjs`의 `CHECKS`입니다. 새 검사를 만들면 여기에 추가해야 CI가 돌립니다.

`npm run balance`는 기획서 §13의 성장 시나리오 9개에 대해 몬스터 수치, 전투력, 웨이브·보스 처치 예상 시간을 기획서 값과 나란히 표로 보여 줍니다. 계산 모델은 `src/balance.mjs` 첫머리에 있습니다. 수치를 일부러 바꿨다면 `npm run balance -- --write`로 `tests/balance.snapshot.json`을 다시 만들고, PR에서 그 차이를 함께 검토합니다. `npm run balance:newplayer`는 새 저장으로 1-1부터 10스테이지에 도착할 때까지를 실제 보상표로 따라가(`src/newplayer.mjs`) 웰컴 우편이 있을 때·없을 때·예전 우편일 때의 전투력을 비교합니다. `npm run test:balance`는 우편이 10스테이지 전투력을 30% 넘게 올리지 않는지 확인합니다(GS-024). `npm run sim:economy`는 하루 30분 접속·8시간 오프라인 2회·미션과 출석을 하는 플레이어를 30일 동안 따라가(`scripts/sim-economy.mjs`) 날마다 스테이지, 전투력, 재화 잔액, 소환 수를 보여 주고, 3일 이상 정체나 골드 과잉을 실패로 표시합니다(GS-033). 보상표를 일부러 바꿨다면 `npm run sim:economy -- --write`로 `tests/economy.snapshot.json`을 다시 만듭니다.

## 버전과 업데이트 (#37, #55)

앱 버전은 `package.json`의 `version`(SemVer) 하나입니다. **main에 병합될 때마다 release 워크플로가 자동으로 올리므로 PR에서 직접 바꾸지 않습니다.** 빌드가 이 값을 게임(설정 화면에 표시)과 사이트 루트의 `version.json`에 넣습니다. 저장 형식 버전 `SAVE_VER`(`src/rules.js`)는 별개입니다.

**정식 런칭 전이라 `0.x`입니다**(0.0.1부터 시작). `1.0.0`은 정식 런칭 때 한 번 붙입니다.

| 올릴 자리 | 언제 | 하는 법 |
|---|---|---|
| patch (`0.0.4`) | 기본. 버그 수정, 작은 변경 | 아무것도 하지 않음 |
| minor (`0.2.0`) | 큰 콘텐츠·기능 | PR에 `release:minor` 라벨 |
| major (`1.0.0`) | 정식 런칭 (그 뒤로는 옛 클라이언트와 호환되지 않는 변경) | PR에 `release:major` 라벨. major가 오르면 항상 강제 업데이트가 됩니다 |

- `0.x` 동안 옛 버전과 호환되지 않는 변경(저장 형식 등)은 major 대신 `FORCE_UPDATE = true`로 강제 업데이트하고, 필요하면 `src/rules.js`의 `MIN_CLIENT_VERSION`을 그 버전으로 올립니다. 저장 형식이 바뀌면 `SAVE_VER`도 올립니다.
- 심각한 오류를 고치는 PR은 `src/rules.js`의 `FORCE_UPDATE`를 `true`로 바꿉니다. 그 배포 한 번만 강제되고, **다음 배포에서 release 워크플로가 자동으로 `false`로 돌립니다.**
- 게임은 시작할 때, 백그라운드에서 돌아올 때, 화면이 켜진 동안 5분마다 `version.json`을 캐시 없이 확인합니다. 실패하면 조용히 넘어가고 연결이 돌아오면 다시 확인합니다.
- 강제 업데이트(`forceUpdate`, major 상승, 최저 버전 미만): 게임 안 알림을 띄우고, 보스·던전 전투나 웨이브, 소환·강화·성급 연출이 끝난 뒤 로컬 저장과(로그인 시) 서버 저장이 성공해야만 새로고침합니다. 실패하면 다시 시도 버튼을 보여 줍니다.
- 그 밖의 업데이트: 열린 탭의 플레이를 끊지 않습니다. 다음 방문이나 직접 새로고침, 또는 백그라운드에서 돌아온 뒤 저장이 성공하면 조용히 반영합니다.
- 서버(`save` 함수)는 `MIN_CLIENT_VERSION`보다 낮은 앱의 저장을 `426 CLIENT_VERSION_UNSUPPORTED`로 거절하고, 게임은 업데이트 알림을 띄운 뒤 업로드를 멈춥니다. 거절된 진행은 기기 대기열에 남아 새 버전이 올립니다. 함수는 같은 배포에서 클라이언트보다 먼저 자동으로 올라갑니다.
- 캐시: `vercel.json`이 `index.html`과 `version.json`은 `no-cache`/`no-store`로, 해시가 붙은 `assets/`는 1년 캐시로 보냅니다. 서비스 워커는 쓰지 않습니다.

## 폴더 구조

```
rpg-game/
├── src/
│   ├── rules.js         # 데이터와 능력치·전투력·몬스터·닉네임 규칙 (게임과 서버가 함께 씀)
│   ├── balance.mjs      # 기획서 §13 밸런스 표 계산 (Node 전용, npm run balance)
│   ├── newplayer.mjs    # 신규 플레이어 10스테이지 시뮬레이션 (Node 전용, npm run balance:newplayer)
│   ├── game/            # 게임 로직과 화면. NN-이름.js 파일을 이름순으로 이어 붙여 스크립트 하나로 씁니다
│   │                    #   (규칙은 src/game-source.mjs 머리 주석). 00 상태·저장, 10 전투, 20 캔버스, 30 화면,
│   │                    #   40 장비, 50 전직·소환, 55 상점·탭, 60 자리비움·우편·랭킹, 70 미션, 75 던전, 80 입력·루프, 90 업데이트·시작
│   ├── game-source.mjs  # src/game/ 이어 붙이기 (빌드와 검사가 함께 씀)
│   ├── game-data.js     # 게임이 읽는 수치표: 강화 확률·비용, 상점 가격, 소환 확률·천장, 초반 숲 스테이지·웨이브 구성,
│   │                    #   장비 드롭·무기 품질 확률, 공격 대상 수 등
│   ├── game.css         # 스타일
│   ├── sfx.js           # 효과음(WebAudio 합성음)과 진동
│   ├── shell.html       # HTML 템플릿 (빌드가 index.html 대신 씀)
│   ├── art-map.json     # 아트 키 → art/ 파일 이름
│   ├── vite-main.js     # 진입점: cloud 빌드
│   ├── vite-device.js   # 진입점: device 빌드
│   ├── cloud-*.js/.mjs  # 로그인 화면, 클라우드 저장·동기화, 랭킹 API (cloud-*.html: 시작·계정·충돌 화면 조각)
│   ├── vendor/          # Supabase JS (cloud 빌드가 씀)
│   ├── check-*.py       # Playwright 검사 (check_build.py: 빌드와 로컬 서버, check_env.py: Chrome 경로)
├── scripts/             # check(검사), deploy-server(서버 배포), release(버전), sim-economy(경제 시뮬레이션)
├── supabase/            # 마이그레이션, Edge Function `save`, 서버 테스트
├── tests/               # Node 단위 테스트
├── art/                 # 게임 아트. 새 파일은 bg/ mob/ boss/ gear/ icon/ illust/ 같은 하위 폴더에 둡니다(docs/asset-list.md 0-2)
├── docs/                # 기획서(design-v0.4, 이전판 v0.3), 강화 수치표, 필요 에셋 목록과 대조표(asset-list.md)
├── index.html           # Vite 진입용 빈 페이지 (내용은 src/shell.html)
├── DEPLOY.md            # 배포 절차
└── README.md
```

## 새 동료/스킨 아트 추가 방법

### 1. 아트 파일 준비

투명 WebP 파일을 `art/char/` 폴더에 추가합니다. 폴더와 파일 이름 규칙은 [docs/asset-list.md](docs/asset-list.md) 0-2를 따릅니다. 기존 동료 그림은 `art/` 바로 아래에 있으며 옮기지 않습니다.
- 동료 스프라이트: 투명 배경, 220px 높이 (하늘은 240px)
- 스킨 스프라이트: 기본 동료와 동일한 규격

### 2. `src/art-map.json` 수정

키와 `art/` 기준 경로(`char/<파일명>.webp`)를 추가합니다. Vite 빌드가 이 파일을 읽습니다.

```json
"newHero": "char/new-hero.webp",
"newHeroXmas": "char/new-hero-xmas.webp"
```

### 3. `src/rules.js` 수정

**동료 추가**: `HEROES` 객체에 추가합니다. 서버의 저장 검증과 랭킹 전투력도 이 목록을 씁니다. 병합하면 release 워크플로가 Edge Function을 클라이언트보다 먼저 다시 배포합니다([DEPLOY.md](DEPLOY.md)). 함수가 옛 목록이면 새 동료를 가진 저장이 서버에서 거부되니, 워크플로의 서버 배포 단계가 성공했는지 확인합니다.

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

**스프라이트 좌우 반전**: 필요하면 `src/game/00-core.js`의 `SPRITE_FLIP` 객체에 추가

```javascript
const SPRITE_FLIP = {
  roro: true,
  newHero: false,  // 오른쪽을 보면 false, 왼쪽을 보면 true
};
```

### 4. 확인

```bash
npm run dev -- --mode device
```

브라우저에서 `http://localhost:5173/?test`를 열어 확인하고, `npm run check`로 검사를 돌립니다.

## 이슈 작성

버그, 기능 개선, 새 기능, 기획과 밸런스, 아트와 UI는 GitHub 이슈 양식으로 작성하면 됩니다. 작성 방법과 Codex, Claude 호출 방법은 [이슈 작성 가이드](.github/ISSUE_GUIDE.md)를 참고하세요.

---

**라이선스**: 게임 로직과 아트의 권리는 프로젝트 소유자의 확인이 필요합니다. 폰트(Jua)는 OFL 라이선스를 따릅니다. 파일별 확인된 출처와 미확인 항목은 [리소스 출처와 라이선스](docs/licenses.md)에 정리했습니다.
