# Supabase: 로그인 · 클라우드 저장 · 랭킹 (#34)

운영(`https://pink-island-eight.vercel.app`)에서 게스트·Google·이메일(#50) 로그인, 클라우드 저장, 단일 기기 세션, 서버 저장 검증, 활동 지표가 동작합니다. 랭킹(마이그레이션 `20261124040000`)은 #47 머지 후 아래 배포 절차로 적용합니다.

## 구성

| 파일 | 내용 |
|---|---|
| `migrations/20261124000000_cloud_save.sql` | `profiles`, `saves`, `save_backups`, 본인 읽기 RLS, 원자적 저장 함수 |
| `migrations/20261124010000_active_session.sql` | 계정당 활성 세션 하나. 새 기기 로그인 시 이전 세션의 읽기·쓰기 차단 |
| `migrations/20261124020000_bound_save_history.sql` | 자동 백업을 계정별 최신 720개로 제한 |
| `migrations/20261124030000_activity_days.sql` | `saves` 트리거로 계정·서울 날짜별 저장 횟수와 최고 스테이지 기록 (D1/D7, 이탈 스테이지) |
| `migrations/20261124040000_leaderboard.sql` | 닉네임, `leaderboard_entries`(보드별 최고 기록, 그림자 숨김), `cheat_flags`, 서비스 역할 전용 함수 |
| `functions/save/handler.mjs` | Edge Function 본체. `index.ts`가 환경변수를 넣어 실행 |
| `dashboard/save.ts` | 대시보드 편집기에 붙여 넣는 단일 파일. `python3 supabase/prepare-dashboard.py`로 생성하며 `src/rules.js`를 함께 묶음 |
| `tests/` | 핸들러 Node 테스트, SQL 테스트 |

모든 쓰기는 Edge Function(서비스 키)으로만 합니다. 클라이언트에는 프로젝트 URL과 공개 키만 들어갑니다.

## `save` 함수 동작

| 요청 | 동작 |
|---|---|
| `POST ?operation=activate` | 이 세션을 활성 세션으로 등록 (`replace`로 기존 세션 대체 여부 지정) |
| `GET ?save_ver=N` | 서버 저장과 `server_time` 반환. 클라이언트보다 새 버전 저장은 내려주지 않음 (409) |
| `POST` (본문 `base_revision`, `save_ver`, `data`, `client_version`) | 앱 버전이 `MIN_CLIENT_VERSION`(`src/rules.js`)보다 낮으면 `426 {error:'CLIENT_VERSION_UNSUPPORTED', minClientVersion}`로 거절(#37, `client_version`이 없는 옛 클라이언트는 1.0.0으로 봄). 크기(64KB)·형식·게임 값 범위(`validGameData`, 벗어나면 422) 확인 후 revision 기반 저장. 게스트가 아니면 `src/rules.js`로 전투력을 다시 계산해 랭킹 기록 |
| `GET ?operation=leaderboard&board=stage\|power` | 상위 100명과 내 순위 |
| `POST ?operation=delete_account` (본문 `{"confirm":"delete"}`) | 활성 세션에서만 인증 사용자를 서비스 키로 삭제. 모든 게임 테이블이 `auth.users`를 `on delete cascade`로 참조하므로 저장·백업·세션·활동·랭킹·의심 기록이 함께 지워짐 (#34) |
| `POST ?operation=nickname` | 닉네임 등록 (한글 2~10자, 영문·숫자 4~16자, 중복 409, 게스트 403) |

- 클라이언트는 5초마다 기기에 저장하고, 서버에는 중요한 행동 직후(3초 디바운스), 바뀐 내용이 있을 때 60초마다, 화면을 떠날 때(`keepalive`)만 보냅니다.
- 서버 응답의 `server_time`으로 기기 시계를 보정합니다. 오프라인 보상과 서울 날짜 초기화는 보정된 시각을 쓰고, 오프라인 보상은 서버가 마지막 저장 이후 본 시간을 넘지 않습니다.
- 의심 기록(전투력 상한 초과, 열린 스테이지 초과, 보유하지 않은 동료)은 거부하지 않고 랭킹에서만 숨깁니다. 숨김 해제는 운영자가 `leaderboard_entries.hidden`을 직접 바꿉니다.
- `src/rules.js`의 `MIN_CLIENT_VERSION`을 올리면 함수를 다시 배포해야 거절이 시작됩니다. 정적 파일(`version.json`)과 함수를 같은 배포 단계에서 함께 올립니다.
- `src/rules.js`의 `HEROES`가 바뀌면(새 동료 등) 함수를 다시 배포해야 합니다. 그대로 두면 새 동료를 가진 저장이 422로 거부됩니다(기기 진행은 보존).

## 배포 절차

대시보드 SQL Editor로 적용한 마이그레이션은 이력이 남지 않으므로, 적용 전에 어떤 객체가 있는지 먼저 확인합니다.

**0. 인증 설정 (최초 1회, 주소가 바뀔 때)**
- Authentication → URL Configuration: **Site URL** = `https://pink-island-eight.vercel.app`, **Redirect URLs**에 `https://pink-island-eight.vercel.app/**` (로컬·Preview에서 시험하려면 그 주소도). 빠지면 Google 로그인 후 `localhost:3000`으로 돌아갑니다.
- Authentication → Providers: 익명 로그인 켜기, Google 공급자 설정, Email 공급자 켜기(아래 '이메일·비밀번호 로그인').
- Edge Functions → Secrets: `GAME_ALLOWED_ORIGIN` = `https://pink-island-eight.vercel.app` (쉼표로 여러 개, 와일드카드 불가). `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`는 Supabase가 기본 제공합니다.

**0-1. 이메일·비밀번호 로그인 (#50)**

클라이언트는 Supabase Auth의 `signUp`, `signInWithPassword`, `resetPasswordForEmail`, `updateUser`만 씁니다. 비밀번호는 Supabase Auth가 보관하고, 게임 서버나 테이블에는 저장하지 않습니다.

- Authentication → Sign In / Providers → **Email**: 켜기.
  - **Minimum password length** = `8` (화면 검사와 같은 값. 기본값 6을 그대로 두면 화면과 서버 규칙이 달라집니다).
  - **Password requirements**: 기본(제한 없음) 권장. 더 엄격하게 바꾸면 화면 안내 문구도 함께 고칩니다.
  - **Confirm email**: 친구 테스트 기간에는 **끄기** 권장. 끄면 가입 즉시 게임이 시작됩니다. 켜면 가입 후 "가입 확인 메일을 보냈습니다"가 나오고, 메일 링크를 누르면 같은 브라우저에서 로그인된 채 게임이 시작됩니다. 코드는 두 설정을 모두 처리하므로 대시보드에서 언제든 바꿀 수 있습니다.
  - **Allow new users to sign up**: 주소를 아는 누구나 가입하게 하려면 켜 둡니다. 초대한 사람만 받으려면 끄고, Authentication → Users → **Add user**(또는 Invite)로 계정을 미리 만들어 줍니다. 가입이 꺼져 있으면 화면에 "지금은 새 가입을 받지 않습니다."가 나옵니다.
- Authentication → URL Configuration: 위의 `https://pink-island-eight.vercel.app/**`가 가입 확인 링크와 비밀번호 재설정 링크(`https://pink-island-eight.vercel.app/?auth=recovery`)를 함께 허용합니다. Preview·로컬에서 시험하면 그 주소의 `/**`도 넣습니다.
- 메일 발송: Supabase 기본 메일 서버는 **프로젝트 팀원 주소로만**, 시간당 몇 통만 보냅니다. 친구가 비밀번호 재설정(또는 가입 확인) 메일을 받으려면 Authentication → Emails → **SMTP Settings**에 외부 SMTP(예: Resend, SES)를 설정합니다. 메일 템플릿은 기본값(`{{ .ConfirmationURL }}`)을 그대로 씁니다.
- 무차별 대입 방어: 별도 서버를 두지 않고 공급자 기능을 씁니다.
  - Authentication → Rate Limits: 로그인·가입(토큰 발급), 메일 발송, 검증 요청 제한을 확인합니다. 기본값으로 시작하고, 테스트 인원이 늘면 메일 발송 한도만 SMTP에 맞게 올립니다.
  - Authentication → Attack Protection: 가입이 공개라면 CAPTCHA(hCaptcha/Turnstile)를 검토합니다(켜면 클라이언트에 토큰 전달 코드가 추가로 필요합니다). **Prevent use of leaked passwords**(유료 플랜)를 켜면 유출된 비밀번호는 "유출된 적 있는 비밀번호입니다"로 거부됩니다.
- 화면 동작
  - 오류는 한국어로만 보여 줍니다(틀린 비밀번호, 이미 가입된 이메일, 약한 비밀번호, 이메일 형식, 요청 제한 등). Auth 서버의 원문은 화면에 나오지 않습니다(`src/cloud-email.mjs`).
  - 이메일 로그인 성공 시 Google과 같이 `activate(replace=true)`로 이 기기 세션을 활성화하고, 다른 기기는 로그아웃됩니다.
  - 처음 로그인한 이메일 계정에 이 기기의 계정 저장이 없고 서버 저장도 없으면, 기기 전용 진행(`goddess-spring-offline-v1`, `goddess-spring-v03` 중 더 앞선 것)을 계정 저장으로 복사해 서버에 올립니다. 원본 키는 지우지 않고, 옮긴 키에는 `<키>-moved-to-account` 표시를 남겨 다른 계정으로 두 번 옮기지 않습니다. 서버에 다른 저장이 있으면 기존 충돌 대화로 고르게 합니다.
  - 게스트는 설정 → **이메일 계정 연결**에서 `updateUser({ email, password })`로 같은 사용자를 정식 계정으로 바꿉니다. 사용자 ID와 클라우드 저장이 그대로 이어지고, 연결 직후 토큰을 새로 받아 랭킹 닉네임을 등록할 수 있습니다. Confirm email이 켜져 있으면 확인 메일의 링크를 누른 뒤에 연결이 끝납니다.
  - 이메일 계정은 게스트가 아니므로(`is_anonymous=false`) 서버 변경 없이 닉네임 등록과 랭킹에 참여합니다.

**1. 현재 상태 확인** (읽기 전용)

```sql
select
  to_regclass('public.saves') is not null                                    as m1_cloud_save,
  to_regprocedure('public.claim_game_session(uuid,uuid,boolean)') is not null as m2_active_session,
  exists(select 1 from pg_proc where proname = 'write_game_save'
         and prosrc like '%offset 720%')                                      as m3_bounded_history,
  to_regclass('public.activity_days') is not null                            as m4_activity_days,
  to_regclass('public.leaderboard_entries') is not null                      as m5_leaderboard;
```

**2. 마이그레이션 적용**: `false`인 것만 번호 순서대로 SQL Editor에 붙여 넣어 실행하고, 1번 쿼리로 다시 확인합니다. 앞 번호가 빠진 채 뒤 번호를 적용하지 않습니다.

**3. 함수 배포**
1. 롤백용으로 대시보드 `save` 편집기의 현재 코드를 복사해 둡니다.
2. `python3 supabase/prepare-dashboard.py` → `supabase/dashboard/save.ts` 내용을 편집기에 통째로 붙여 넣고 Deploy.
3. 함수 Logs에 시작 오류가 없는지 확인합니다.

**4. 확인**: 시크릿 창에서 게스트로 플레이해 「클라우드 저장됨」을 확인합니다. 게임 탭 콘솔에서 잘못된 저장을 보내면 422가 나와야 합니다(데이터는 바뀌지 않음).

```js
const k = Object.keys(localStorage).find(k => /^sb-.*-auth-token$/.test(k));
const token = JSON.parse(localStorage.getItem(k)).access_token;
const r = await fetch(__CLOUD_CONFIG.url + '/functions/v1/save', { method: 'POST',
  headers: { Authorization: 'Bearer ' + token, apikey: __CLOUD_CONFIG.key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ base_revision: 0, save_ver: 4, data: { ver: 4, gold: -1 } }) });
console.log(r.status, await r.json());   // 422 invalid_game_data
```

이메일 로그인은 새 주소로 가입 → 새로고침 후 그대로 게임에 들어가는지 → 로그아웃 후 틀린 비밀번호의 한국어 오류 → 재설정 메일 링크로 새 비밀번호 설정까지 확인합니다.

랭킹은 Google 또는 이메일 계정으로 로그인해 트로피 버튼 → 닉네임 등록 후, 다음 클라우드 저장 때 내 순위가 보이는지 확인합니다.

**5. 롤백**: 함수는 1단계에서 복사해 둔 코드를 다시 붙여 넣습니다. 클라이언트는 Vercel에서 이전 배포를 Promote합니다. 새 테이블은 기존 저장과 독립적이라, 문제가 있으면 해당 마이그레이션의 함수·트리거·테이블만 `drop`합니다.

## 로컬 검증

- `npm run test:cloud`: 클라우드 동기화와 `save` 핸들러(랭킹 포함)
- `npm run test:rules`: 능력치·전투력·닉네임 규칙
- `npm run test:balance`: 몬스터 스케일링과 기획서 §13 밸런스 시나리오
- SQL 테스트는 Docker Postgres에 최소 `auth` 스키마(`auth.users`, `auth.sessions`, `auth.uid()`, `auth.jwt()`, `anon`·`authenticated`·`service_role` 역할)를 만든 뒤 마이그레이션을 순서대로 적용하고 `tests/*.sql`을 실행합니다. `save_history.sql`, `activity_days.sql`, `leaderboard.sql`이 현재 기준입니다. `cloud_save.sql`과 `active_session.sql`은 세션 도입 전 함수 시그니처를 써서 고쳐야 합니다.

## 남은 일

- 치팅 기준 추가: 계정 나이별 전투력 상한, 저장 간 급등 (새 밸런스로 시뮬레이션 후), 서버 검증 2단계(재화 증가량 상한)
- 요청 제한, 익명 가입 CAPTCHA
- 개인정보 처리방침 (Google OAuth 정식 전환 전 필요). 계정 삭제는 설정 → 계정 삭제로 동작합니다.
- 저장 기록 복구 화면, 이전 기기의 미동기화 진행을 서버에 보류 저장하는 흐름
- Apple 로그인, 유료 재화의 서버 권위 처리(결제 도입 시)
