# 배포 (#55)

변경을 운영(`https://pink-island-eight.vercel.app`)에 올리는 절차를 한곳에 모은 문서입니다. 클라이언트는 Vercel(Vite 빌드), 서버는 Supabase(마이그레이션과 Edge Function)입니다.

## 한눈에 보기

```
PR 열기 ─▶ CI: npm run check (Node 테스트 + 빌드 2종 + Playwright 26개)
        └▶ (원할 때만) PR에 preview 라벨 → pr-preview 워크플로가 임시 미리보기 (device 빌드, 로그인 없음)

main 병합 ─▶ release 워크플로 (.github/workflows/release.yml)
              1. Node 테스트
              2. 서버 배포: 마이그레이션 → GAME_ALLOWED_ORIGIN → Edge Function   (npm run deploy:server)
              3. 버전 올리기: patch 자동 (라벨로 minor/major), FORCE_UPDATE 자동 끄기
              4. "release: vX.Y.Z" 커밋과 태그를 main에 푸시
              5. Vercel CLI로 그 release 커밋을 운영에 빌드·배포 (version.json도 빌드가 만듦)
```

서버가 먼저 올라가고, 서버 배포가 실패하면 release 커밋이 만들어지지 않아 클라이언트도 나가지 않습니다.

**Vercel 배포 횟수**: Hobby 요금제는 하루 100회까지 배포를 만들 수 있고, Git 푸시로 생긴 배포는 빌드를 건너뛰어도(Ignored Build Step) 한 번으로 셉니다. 그래서 `vercel.json`의 `git.deploymentEnabled`로 `main`, `claude/**`, `codex/**` 브랜치의 Git 자동 배포를 끄고, 운영은 release 워크플로가, PR 미리보기는 라벨을 붙였을 때만 pr-preview 워크플로가 만듭니다. 병합 1번이 운영 배포 1번입니다. 고정 미리보기(`preview` 브랜치)는 지금처럼 Git 자동 배포를 씁니다. 다른 이름의 브랜치는 자동 배포가 켜져 있으니, 작업 브랜치는 `claude/`, `codex/`로 시작하거나 `vercel.json`에 접두어를 추가합니다.

| 누가 | 할 일 |
|---|---|
| 자동 | 검사, 서버 배포, 버전 올리기, `version.json` 생성, `FORCE_UPDATE` 끄기, 운영 배포, 자산 해시 |
| 사람 (매번) | PR 병합. 필요하면 PR에 `release:minor`/`release:major` 라벨, 심각한 수정이면 `src/rules.js`의 `FORCE_UPDATE = true`. 화면을 볼 PR에는 `preview` 라벨 |
| 사람 (최초 1회) | 아래 '최초 1회 설정' |

## 최초 1회 설정

여기까지 해 두면 그 뒤로는 병합만 하면 됩니다. 값은 저장소에 커밋하지 않습니다.

### 1. GitHub 저장소 Secrets와 Variables

Settings → Secrets and variables → Actions.

| 종류 | 이름 | 값 | 어디서 |
|---|---|---|---|
| Secret | `SUPABASE_ACCESS_TOKEN` | Supabase 계정 액세스 토큰 | Supabase 대시보드 → 오른쪽 위 계정 → Access Tokens → Generate |
| Secret | `SUPABASE_PROJECT_REF` | 프로젝트 ref (`https://<ref>.supabase.co`의 20글자) | Project Settings → General |
| Secret | `SUPABASE_DB_PASSWORD` | 데이터베이스 비밀번호 | Project Settings → Database (모르면 여기서 재설정) |
| Variable | `GAME_ALLOWED_ORIGIN` | `https://pink-island-eight.vercel.app,<고정 미리보기 주소>` | 아래 '미리보기'. 정확한 주소만, 쉼표로 구분, 끝에 `/` 없이, 와일드카드 불가 |
| Secret | `VERCEL_TOKEN` | Vercel 액세스 토큰 | Vercel → Account Settings → Tokens → Create (범위: 이 프로젝트가 있는 팀) |
| Secret | `VERCEL_ORG_ID` | 팀(또는 개인 계정) ID | Vercel → 팀 Settings → General → Team ID (개인 계정이면 Account Settings → General → Vercel ID) |
| Secret | `VERCEL_PROJECT_ID` | 프로젝트 ID | Vercel → 프로젝트 Settings → General → Project ID |
| Secret (선택) | `RELEASE_TOKEN` | main에 푸시할 수 있는 토큰 | main 브랜치 보호 규칙이 Actions의 푸시를 막을 때만 (아래 3번) |

Supabase 세 Secret이 없으면 release 워크플로는 서버 배포를 건너뛰고 경고만 남긴 채 클라이언트를 내보냅니다. **Vercel 세 Secret이 없으면 운영 배포가 실패로 표시되고 클라이언트가 나가지 않습니다.** 등록한 뒤 Actions → release → Run workflow로 다시 돌립니다. PR 미리보기도 이 세 값을 씁니다. `GAME_ALLOWED_ORIGIN`이 비어 있으면 프로젝트에 이미 있는 값을 그대로 둡니다.

### 2. 첫 서버 배포는 자동으로 기존 상태를 인식합니다

지금까지 마이그레이션은 SQL Editor로 적용해서 이력이 없습니다. 첫 `deploy:server` 실행이 다섯 개 마이그레이션(`20261124000000`~`20261124040000`)의 테이블·함수가 있는지 확인해 이미 적용된 것은 '적용됨'으로 기록하고(`supabase migration repair`), 빠진 것만 적용합니다. 사람이 SQL을 실행할 일은 없습니다. 순서가 어긋나 있으면(앞 번호가 없는데 뒤 번호가 있음) 아무것도 바꾸지 않고 멈춥니다.

### 3. Actions가 main에 푸시할 수 있게

- Settings → Actions → General → Workflow permissions: **Read and write permissions**.
- main에 브랜치 보호 규칙(병합 전 PR 필수 등)이 있으면 기본 토큰의 푸시가 거절됩니다. 규칙에서 GitHub Actions를 우회 허용하거나, main에 푸시할 수 있는 fine-grained 토큰(Contents: Read and write)을 `RELEASE_TOKEN` Secret으로 넣습니다.

### 4. 라벨

Issues → Labels에서 `release:minor`, `release:major`, `preview` 라벨을 만듭니다. `release:*`를 PR에 붙이면 그 병합의 버전이 minor/major로 오르고, `preview`를 붙이면 그 PR의 임시 미리보기가 만들어집니다.

### 5. Vercel

- Settings → Environment Variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`를 **Production과 Preview**에 넣습니다(공개 값). 없으면 cloud 빌드가 실패합니다.
- 빌드 명령, 결과 폴더, 브랜치별 Git 자동 배포 끄기(`git.deploymentEnabled`), 캐시 헤더는 `vercel.json`에 있어 대시보드에서 바꿀 것이 없습니다.
- 고정 미리보기 주소를 정합니다(아래 '미리보기').

### 6. Supabase 대시보드 인증 설정

CLI 배포가 다루지 않는 설정입니다. 처음 한 번, 주소가 바뀔 때만 합니다. 자세한 항목은 [supabase/README.md](supabase/README.md)의 '대시보드 인증 설정'에 있습니다.

- Authentication → URL Configuration: **Site URL** = 운영 주소, **Redirect URLs** = `https://pink-island-eight.vercel.app/**`와 `<고정 미리보기 주소>/**` 두 개만
- Authentication → Providers: 익명, Google, Email(최소 비밀번호 8자)
- 친구에게 메일(가입 확인, 비밀번호 재설정)을 보내려면 SMTP 설정
- Google Cloud Console → OAuth 동의 화면: **개인정보처리방침 링크** = `https://pink-island-eight.vercel.app/privacy.html`(#90, `public/privacy.html`이 두 빌드에 그대로 들어갑니다)

## 환경 변수와 설정 한눈에

| 이름 | 공개 여부 | 넣는 곳 | 쓰는 곳 |
|---|---|---|---|
| `SUPABASE_URL` | 공개 | 로컬 `.env`, Vercel(Production, Preview) | cloud 빌드 |
| `SUPABASE_PUBLISHABLE_KEY` | 공개 | 로컬 `.env`, Vercel(Production, Preview) | cloud 빌드 |
| `SUPABASE_ACCESS_TOKEN` | 비밀 | GitHub Secret (로컬 배포 시 셸 또는 `.env.deploy`) | `deploy:server` |
| `SUPABASE_PROJECT_REF` | 비밀 | GitHub Secret (로컬 배포 시 셸 또는 `.env.deploy`) | `deploy:server` |
| `SUPABASE_DB_PASSWORD` | 비밀 | GitHub Secret (로컬 배포 시 셸 또는 `.env.deploy`) | `deploy:server` (마이그레이션) |
| `GAME_ALLOWED_ORIGIN` | 공개 | GitHub Variable → 배포 때 함수 비밀값으로 들어감 | `save` 함수의 CORS 허용 주소(정확히 일치) |
| `RELEASE_TOKEN` | 비밀, 선택 | GitHub Secret | release 커밋 푸시 |
| `VERCEL_TOKEN` | 비밀 | GitHub Secret | release(운영 배포), pr-preview |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | 공개에 가까움 | GitHub Secret | release(운영 배포), pr-preview |
| `SUPABASE_SERVICE_ROLE_KEY` | 비밀 | **어디에도 넣지 않음.** Supabase가 함수에 자동 제공 | `save` 함수 |

`.env.example`에는 공개 값 두 개만 있고, 서비스 역할 키·DB 비밀번호·액세스 토큰은 넣지 않습니다. `.env`, `.env.deploy`는 git이 무시합니다.

## 평소 흐름

### PR

1. 브랜치에서 작업하고 `npm run check`로 확인합니다(README '검사').
2. PR을 엽니다. CI가 같은 `npm run check`를 돌립니다. 화면을 직접 볼 PR이면 `preview` 라벨을 붙입니다. pr-preview 워크플로가 임시 주소를 PR 댓글로 답니다. 새 커밋을 반영하려면 라벨을 뗐다가 다시 붙입니다.
3. `package.json`의 `version`은 건드리지 않습니다. 필요하면 라벨만 붙입니다.
4. `src/rules.js`나 `supabase/`를 바꾸면 CI가 "Server deploy on merge" 안내를 남깁니다. 병합하면 함수가 자동으로 다시 배포된다는 뜻입니다.
5. 새 마이그레이션은 `supabase/migrations/<YYYYMMDDHHMMSS>_<이름>.sql`로 추가합니다. 이미 적용된 파일은 고치지 않습니다.

### 병합 후

- Actions → release 실행 요약에 `Released vX.Y.Z`가 나오면 끝입니다. 1~2분 뒤 운영 설정 화면의 '버전'이 그 값으로 바뀝니다.
- 서버 배포가 실패하면 release가 멈추고 운영은 이전 상태 그대로입니다. 로그를 보고 고친 PR을 다시 병합하거나, Actions → release → Run workflow로 다시 돌립니다.
- 병합이 연달아 들어와 release 중에 main이 바뀌면, 그 실행은 건너뛰고 다음 실행이 두 변경을 함께 내보냅니다.

### 버전 규칙

- 정식 런칭 전이라 `0.x`입니다(0.0.1부터). 기본은 patch 자동이고, minor는 PR 라벨 `release:minor`나 병합 메시지의 `[minor]`로 올립니다. `release:major`(`[major]`)는 정식 런칭(1.0.0) 때 씁니다. 수동 실행(Run workflow)에서는 bump를 고릅니다.
- `FORCE_UPDATE = true`로 병합하면 그 배포 하나만 강제 업데이트이고, 다음 배포에서 release가 `false`로 돌립니다. 같은 버전을 연달아 강제할 일은 없습니다.
- `MIN_CLIENT_VERSION`(지금 `0.0.0`)은 사람이 PR에서 정합니다. `0.x` 동안 호환되지 않는 변경은 `FORCE_UPDATE`와 함께 이 값을 그 버전으로 올립니다. 함수가 클라이언트보다 먼저 배포되므로 거절은 배포와 함께 시작됩니다.
- 자세한 업데이트 동작은 README '버전과 업데이트'.

## 미리보기

| 종류 | 주소 | 빌드 | 로그인·클라우드 저장 |
|---|---|---|---|
| PR마다 (`preview` 라벨) | pr-preview 워크플로가 PR 댓글로 다는 임시 주소 | device | 없음. 게스트·로그인 없이 기기 저장으로 화면만 확인, `?test` 사용 가능 |
| 고정 | `preview` 브랜치 주소 하나 | cloud (운영과 같음) | 있음. 운영 Supabase를 씀 |

**고정 미리보기 주소 정하기 (최초 1회)**: Vercel은 브랜치마다 `pink-island-eight-git-preview-<팀 이름>.vercel.app` 같은 고정 주소를 줍니다(Deployments에서 preview 브랜치 배포를 열면 보임). 더 짧은 주소를 원하면 Settings → Domains에서 주소를 추가하고 Git Branch를 `preview`로 지정합니다. 정한 주소를 Supabase Redirect URLs(`/**` 붙여서)와 GitHub Variable `GAME_ALLOWED_ORIGIN`에 넣습니다. 친구가 Vercel 로그인 없이 열게 하려면 Settings → Deployment Protection에서 미리보기 보호를 끕니다.

**브랜치를 고정 미리보기에 올리기**: Actions → preview → Run workflow → 브랜치 이름. `preview` 브랜치가 그 브랜치로 바뀌고 Vercel이 다시 빌드합니다. 미리보기는 운영 함수를 쓰므로, 서버 변경이 있는 브랜치는 병합 전까지 서버 쪽이 운영 버전이라는 점을 감안합니다.

**로컬**: `npm run dev -- --mode device`로 로그인 없이 확인합니다. 로그인 흐름은 고정 미리보기에서 확인합니다(로컬 주소는 Redirect URLs와 `GAME_ALLOWED_ORIGIN`에 넣지 않습니다).

## 서버 배포 자세히

`npm run deploy:server`(`scripts/deploy-server.mjs`)가 Supabase CLI(`supabase` devDependency, 버전 고정)로 순서대로 실행합니다.

1. 마이그레이션 이력 확인. 이력이 비어 있으면 기존 객체를 확인해 적용된 것을 기록 (위 '최초 1회 설정' 2번)
2. `supabase db push`: 아직 적용하지 않은 마이그레이션만 번호 순서로 적용
3. `supabase secrets set GAME_ALLOWED_ORIGIN=...` (값이 있을 때만)
4. `supabase functions deploy`: `supabase/functions/` 아래 함수 전체. `src/rules.js`도 함께 묶여 올라가므로, 규칙을 바꾼 PR은 병합만으로 서버에 반영됩니다. JWT 게이트웨이 검사는 끄고 함수가 직접 토큰을 확인합니다.

손으로 돌릴 때(보통은 필요 없음): 위 세 Secret을 셸이나 `.env.deploy`에 두고 실행합니다.

```bash
npm run deploy:server -- --dry-run
```

```bash
npm run deploy:server
```

`--dry-run`은 적용될 마이그레이션만 보여 주고 아무것도 바꾸지 않습니다.

## 롤백

| 대상 | 방법 | 걸리는 시간 |
|---|---|---|
| 클라이언트 | Vercel → Deployments → 이전 운영 배포 → **Promote** (CLI로 만든 배포도 똑같이 보임) | 즉시 |
| Edge Function | Actions → server → Run workflow → `ref`에 이전 태그(예: `v1.0.3`), `functions_only` 켬 | 1분 |
| 데이터베이스 | 되돌리지 않습니다. 되돌리는 새 마이그레이션을 PR로 추가해 병합 | 병합 1번 |
| 전부 (정석) | 문제 PR을 GitHub에서 Revert → 그 PR 병합. 평소처럼 서버와 클라이언트가 함께 새 버전으로 나감 | 병합 1번 |

- Promote나 함수 롤백은 다음 병합 때 최신 main으로 다시 덮입니다. 급한 불을 끈 뒤 Revert PR로 main도 맞춥니다.
- 클라이언트만 옛 버전으로 돌리면 `version.json`도 옛 값이 되어 업데이트 알림은 뜨지 않습니다. 함수는 최신이어도 옛 클라이언트의 저장을 받습니다(`MIN_CLIENT_VERSION`을 올린 배포가 아니라면).

## 문제 해결

| 증상 | 원인과 조치 |
|---|---|
| release 경고 "Server not deployed" | 세 Secret 중 빠진 것이 있음. 등록 후 Actions → release → Run workflow |
| release가 "push" 단계에서 실패 | Actions의 main 푸시 권한 없음. '최초 1회 설정' 3번 |
| 병합했는데 운영이 안 바뀜 | release 실행이 실패했거나 아직 도는 중. 'Deploy client to Vercel production' 단계가 "Client not deployed"면 Vercel Secret이 없음(최초 1회 설정 1번). 등록 후 Actions → release → Run workflow |
| release 워크플로를 당장 쓸 수 없음 | 로컬에서 `npx vercel@65.9.0 deploy --prod`(Vercel 로그인 필요)로 운영에 올림. 또는 `vercel.json`의 `"main": false`를 지우는 PR로 Git 자동 배포를 되돌림. 어느 쪽이든 버전과 서버는 자동으로 올라가지 않음 |
| Vercel "deployment limit" 오류 | 하루 100회를 넘음. Vercel → Deployments에서 어느 브랜치가 배포를 만들었는지 확인하고, 그 접두어를 `vercel.json`의 `git.deploymentEnabled`에 `false`로 추가 |
| `baseline migrations were applied out of order` | 운영 DB가 손으로 일부만 적용된 상태. 빠진 앞 번호 파일을 확인해 보고, 판단이 어려우면 배포를 멈춘 채 이슈로 남김 |
| 미리보기에서 로그인 후 `localhost:3000`으로 감 | 그 주소가 Redirect URLs에 없음 |
| 미리보기에서 저장이 `origin_not_allowed` | 그 주소가 `GAME_ALLOWED_ORIGIN`에 없음. Variable을 고친 뒤 Actions → release → Run workflow(또는 server 워크플로를 `ref: main`, `functions_only` 끄고)로 돌려야 함수에 반영 |
