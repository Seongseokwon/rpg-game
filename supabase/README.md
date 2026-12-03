# Supabase: 로그인 · 클라우드 저장 · 랭킹 (#34)

운영(`https://pink-island-eight.vercel.app`)에서 게스트·Google·이메일(#50) 로그인, 클라우드 저장, 단일 기기 세션, 서버 저장 검증, 활동 지표, 랭킹이 동작합니다.

**배포는 [DEPLOY.md](../DEPLOY.md)를 따릅니다.** main에 병합하면 release 워크플로가 `npm run deploy:server`(Supabase CLI)로 마이그레이션과 함수를 클라이언트보다 먼저 올립니다. 대시보드 SQL Editor에 붙여 넣거나 함수 코드를 붙여 넣는 단계는 없습니다. 이 문서는 서버 구성과, CLI가 다루지 않는 대시보드 인증 설정을 설명합니다.

## 구성

| 파일 | 내용 |
|---|---|
| `migrations/20261124000000_cloud_save.sql` | `profiles`, `saves`, `save_backups`, 본인 읽기 RLS, 원자적 저장 함수 |
| `migrations/20261124010000_active_session.sql` | 계정당 활성 세션 하나. 새 기기 로그인 시 이전 세션의 읽기·쓰기 차단 |
| `migrations/20261124020000_bound_save_history.sql` | 자동 백업을 계정별 최신 720개로 제한 |
| `migrations/20261124030000_activity_days.sql` | `saves` 트리거로 계정·서울 날짜별 저장 횟수와 최고 스테이지 기록 (D1/D7, 이탈 스테이지) |
| `migrations/20261124040000_leaderboard.sql` | 닉네임, `leaderboard_entries`(보드별 최고 기록, 그림자 숨김), `cheat_flags`, 서비스 역할 전용 함수 |
| `migrations/20261128020000_client_errors.sql` | `client_errors`(플레이어 기기의 처리되지 않은 오류 요약), 서비스 역할 전용 `record_client_error`(계정·오류당 1행, 계정당 시간당 10건, 계정당 100건, 90일 보관) (GS-070) |
| `migrations/20261202000000_temp_nickname.sql` | 서비스 역할 전용 `ensure_nickname`: 닉네임이 없으면 임시 닉네임 `u_` + 서울 날짜(yyyymmdd) + 숫자 6자리를 만들어 돌려줌. 직접 정하는 닉네임에는 `_`를 못 써서 겹치지 않음 |
| `migrations/20261128030000_game_events.sql` | `game_events`(행동 이벤트, 계정 id만), 서비스 역할 전용 `record_game_events`(묶음당 50건, 계정당 시간당 300건, 90일 보관) (GS-071) |
| `migrations/20261202010000_shop_pack_events.sql` | `game_events.name`에 별 구슬 꾸러미 이벤트 `shop_pack_view`·`shop_pack_tap` 추가 (#196) |
| `migrations/20261203000000_first_session_funnel.sql` | `game_events.name`에 `dungeon_enter` 추가, 서비스 역할 전용 `first_session_report`(신규 클라우드 계정의 첫 소환·첫 보스·첫 던전 도달과 D1/D7) (#228) |
| `migrations/20261203020000_dungeon_result.sql` | `game_events.name`에 `dungeon_result` 추가(던전 도전 결과, #228) |
| `migrations/20261203010000_purchase_grants.sql` | `purchase_grants`(검증된 구매, 영수증이 기본 키), 서비스 역할 전용 `grant_purchase`(영수증당 한 번, 다른 계정의 영수증은 `receipt_used`)·`list_purchase_grants`·`mark_purchases_credited` (#230) |
| `migrations/20261202020000_leaderboard_near.sql` | `get_leaderboard`에 내 앞뒤 2명(`near`)과, Edge Function이 상위 100명 목록을 캐시했을 때 건너뛰는 `p_with_top` 추가 (#92) |
| `functions/save/handler.mjs` | Edge Function 본체. `index.ts`가 환경변수를 넣어 실행. 배포할 때 CLI가 `src/rules.js`를 함께 묶음 |
| `tests/` | 핸들러 Node 테스트, SQL 테스트 |

모든 쓰기는 Edge Function(서비스 키)으로만 합니다. 클라이언트에는 프로젝트 URL과 공개 키만 들어갑니다.

## `save` 함수 동작

| 요청 | 동작 |
|---|---|
| `POST ?operation=activate` | 이 세션을 활성 세션으로 등록 (`replace`로 기존 세션 대체 여부 지정) |
| `GET ?operation=ping` | 이 세션이 아직 활성인지와 `server_time`만 반환(저장 데이터 없음, GS-007). 다른 기기에서 로그인했으면 409. 클라이언트는 화면이 보일 때만 15초마다 부름 |
| `GET ?save_ver=N` | 서버 저장과 `server_time` 반환. 클라이언트보다 새 버전 저장은 내려주지 않음 (409) |
| `POST` (본문 `base_revision`, `save_ver`, `data`, `client_version`) | 앱 버전이 `MIN_CLIENT_VERSION`(`src/rules.js`)보다 낮으면 `426 {error:'CLIENT_VERSION_UNSUPPORTED', minClientVersion}`로 거절(#37, `client_version`이 없는 옛 클라이언트는 1.0.0으로 봄). 크기(64KB)·형식·게임 값 범위(`validGameData`, 벗어나면 422) 확인 후 재화 증가 상한(`economyViolation`, 주문서류는 상점 가격으로 환산)을 봅니다. 상한의 3배(`ECON_REJECT_FACTOR`) 이상이면 `422 {error:'economy_rejected'}`로 거절하고 치팅 기록을 남기며, 그 아래로 넘으면 기록만 남기고 받습니다(GS-006). 같은 기준 저장과 비교해 스테이지 진행 속도(`paceViolation`, 스텝당 최소 시간 기준)와 훈련 비용(`trainViolation`, 쓴 골드가 잃은 골드와 벌 수 있었던 골드보다 많음)도 보고, 넘으면 `progress_pace`·`train_unpaid`로 기록만 남깁니다(#92). 그다음 revision 기반 저장. 게스트가 아니면 `src/rules.js`로 전투력을 다시 계산해 랭킹 기록 |
| `GET ?operation=leaderboard&board=stage\|power` | 상위 100명과 내 순위 |
| `POST ?operation=delete_account` (본문 `{"confirm":"delete"}`) | 활성 세션에서만 인증 사용자를 서비스 키로 삭제. 모든 게임 테이블이 `auth.users`를 `on delete cascade`로 참조하므로 저장·백업·세션·활동·랭킹·의심 기록이 함께 지워짐 (#34) |
| `POST ?operation=client_error` (본문 `signature`, `message`, `stack`, `app_version`, `screen`, `user_agent`) | 게임의 `onGameError`가 잡은 오류 요약을 `client_errors`에 기록(GS-070). 본문 4KB, 메시지 500자, 스택 2000자 제한. 같은 계정의 같은 오류는 `{recorded:false}`, 시간당 10건을 넘으면 429. 기기도 같은 오류(메시지·스택 앞부분·앱 버전)는 한 번만, 페이지당 최대 3건만 보냄 |
| `POST ?operation=events` (본문 `app_version`, `events:[{name, detail, at}]`) | 행동 이벤트 묶음을 `game_events`에 기록(GS-071). 본문 8KB, 묶음당 50건, `detail` 200자, 이름은 `first_run`·`tutorial_step`·`stage_reach`·`boss_fail`·`summon`·`offline_claim`·`session_start`·`session_end`·`shop_pack_view`·`shop_pack_tap`·`dungeon_enter`·`dungeon_result`만. 시간당 300건을 넘으면 429. 기기는 이벤트를 모아 30초마다와 화면을 떠날 때(`keepalive`) 보내고, 서버가 실패하면(5xx·오프라인) 다음에 다시 보냄. `?test`와 기기 전용 플레이는 보내지 않음 |
| `GET ?operation=purchases` | 이 계정의 검증된 구매 `{ purchases:[{ receipt_id, product, rewards, granted_at }] }` (#230). 게임은 시작할 때와 화면으로 돌아올 때 물어서(성공한 뒤 30초 안에는 다시 묻지 않음), 아직 없는 영수증마다 `purchase:<receipt_id>` 우편을 하나 넣음(기한 없음, 정리되지 않음). `?test`와 기기 전용 플레이는 묻지 않음 |
| `GET ?operation=nickname` | 지금 닉네임과 임시 여부 `{ nickname, temporary }` (없으면 임시 닉네임을 만듦, 첫 안내용) |
| `POST ?operation=nickname` | 닉네임 등록 (한글 2~10자, 영문·숫자 4~16자, 중복 409). 게스트도 정할 수 있지만 게스트 기록은 랭킹에 오르지 않음 |
| `GET ?operation=leaderboard&board=stage|power` | `{ top, near, me, guest }`. `top`은 상위 100명으로 모든 호출자에게 같아서 함수 인스턴스 안에서 30초 동안 캐시하고, 그 사이에는 DB가 상위 목록 조회를 건너뜀. `near`는 내 앞뒤 2명(내 행은 `me:true`)이고 캐시하지 않음. 기록이나 닉네임이 없으면 `me.rank`는 null이고 `near`는 빈 배열. 숨겨진 계정은 공개 목록에 없지만 자기 순위와 주변은 봄 (#34, #92) |

- 클라이언트는 5초마다 기기에 저장하고, 서버에는 중요한 행동 직후(3초 디바운스), 바뀐 내용이 있을 때 60초마다, 화면을 떠날 때(`keepalive`)만 보냅니다.
- 서버 저장이 계정의 기록입니다. 기기 저장은 그 사본일 뿐이라, 시작할 때 서버 저장과 다르면 묻지 않고 서버 것으로 바꿉니다. 지워지는 사본은 `<계정키>-conflict-backup`·`<계정키>-pending-backup`으로 한 번 남깁니다. 플레이 중에 서버가 앞서 나가면(다른 기기가 저장해 409) 새로고침해 서버 기록으로 이어합니다.
- 연결 없이는 플레이할 수 없습니다. 시작 화면은 세션 활성화와 저장 읽기가 모두 성공해야 게임을 엽니다. 플레이 중에는 15초마다의 세션 확인이 연속 3번 실패하면 저장을 멈추고 시작 화면으로 돌아갑니다(탭이 가려져 있을 때는 확인 자체를 건너뛰므로 세지 않음).
- 서버 응답의 `server_time`으로 기기 시계를 보정합니다. 오프라인 보상과 서울 날짜 초기화는 보정된 시각을 쓰고, 오프라인 보상은 서버가 마지막 저장 이후 본 시간을 넘지 않습니다.
- 의심 기록(전투력 상한 초과, 열린 스테이지 초과, 보유하지 않은 동료)은 거부하지 않고 랭킹에서만 숨깁니다. 숨김 해제는 운영자가 `leaderboard_entries.hidden`을 직접 바꿉니다.
- 함수는 `src/rules.js`를 함께 묶으므로 `MIN_CLIENT_VERSION`이나 `HEROES`(새 동료 등)를 바꾸면 함수가 다시 배포되어야 적용됩니다. release 워크플로가 병합마다 함수를 먼저 배포하고 그다음 클라이언트를 내보내므로 따로 할 일은 없습니다. 서버 배포 단계가 실패하면 클라이언트도 나가지 않습니다. 함수가 옛 목록이면 새 동료를 가진 저장이 422로 거부됩니다(기기 진행은 보존).
- 게이트웨이 JWT 검사는 끕니다(`--no-verify-jwt`). 함수가 모든 요청의 토큰을 `/auth/v1/user`로 직접 확인합니다.

## 대시보드 인증 설정 (CLI가 다루지 않음)

처음 한 번, 그리고 주소가 바뀔 때만 합니다. 전체 체크리스트는 [DEPLOY.md](../DEPLOY.md)의 '최초 1회 설정'에 있습니다.

**인증 공급자와 주소**
- Authentication → URL Configuration: **Site URL** = `https://pink-island-eight.vercel.app`, **Redirect URLs**에 운영 주소와 고정 미리보기 주소 두 개만 `/**`를 붙여 넣습니다(DEPLOY.md '미리보기'). 빠지면 Google 로그인 후 `localhost:3000`으로 돌아갑니다.
- Authentication → Providers: 익명 로그인 켜기, Google 공급자 설정, Email 공급자 켜기(아래 '이메일·비밀번호 로그인').
- 함수 비밀값 `GAME_ALLOWED_ORIGIN`은 대시보드에서 넣지 않습니다. GitHub 저장소 변수 `GAME_ALLOWED_ORIGIN` 하나로 관리하고 배포 때 CLI가 넣습니다(쉼표로 구분한 정확한 주소, 와일드카드 불가). `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`는 Supabase가 기본 제공합니다.

**이메일·비밀번호 로그인 (#50)**

클라이언트는 Supabase Auth의 `signUp`, `signInWithPassword`, `resetPasswordForEmail`, `updateUser`만 씁니다. 비밀번호는 Supabase Auth가 보관하고, 게임 서버나 테이블에는 저장하지 않습니다.

- Authentication → Sign In / Providers → **Email**: 켜기.
  - **Minimum password length** = `8` (화면 검사와 같은 값. 기본값 6을 그대로 두면 화면과 서버 규칙이 달라집니다).
  - **Password requirements**: 기본(제한 없음) 권장. 더 엄격하게 바꾸면 화면 안내 문구도 함께 고칩니다.
  - **Confirm email**: 친구 테스트 기간에는 **끄기** 권장. 끄면 가입 즉시 게임이 시작됩니다. 켜면 가입 후 "가입 확인 메일을 보냈습니다"가 나오고, 메일 링크를 누르면 같은 브라우저에서 로그인된 채 게임이 시작됩니다. 코드는 두 설정을 모두 처리하므로 대시보드에서 언제든 바꿀 수 있습니다.
  - **Allow new users to sign up**: 주소를 아는 누구나 가입하게 하려면 켜 둡니다. 초대한 사람만 받으려면 끄고, Authentication → Users → **Add user**(또는 Invite)로 계정을 미리 만들어 줍니다. 가입이 꺼져 있으면 화면에 "지금은 새 가입을 받지 않습니다."가 나옵니다.
- Authentication → URL Configuration: 위의 `https://pink-island-eight.vercel.app/**`가 가입 확인 링크와 비밀번호 재설정 링크(`https://pink-island-eight.vercel.app/?auth=recovery`)를 함께 허용합니다. 고정 미리보기 주소의 `/**`도 같은 방식으로 허용됩니다.
- 메일 발송: Supabase 기본 메일 서버는 **프로젝트 팀원 주소로만**, 시간당 몇 통만 보냅니다. 친구가 비밀번호 재설정(또는 가입 확인) 메일을 받으려면 Authentication → Emails → **SMTP Settings**에 외부 SMTP(예: Resend, SES)를 설정합니다. 메일 템플릿은 기본값(`{{ .ConfirmationURL }}`)을 그대로 씁니다.
- 무차별 대입 방어: 별도 서버를 두지 않고 공급자 기능을 씁니다.
  - Authentication → Rate Limits: 로그인·가입(토큰 발급), 메일 발송, 검증 요청 제한을 확인합니다. 기본값으로 시작하고, 테스트 인원이 늘면 메일 발송 한도만 SMTP에 맞게 올립니다.
  - Authentication → Attack Protection: 가입이 공개라면 CAPTCHA(hCaptcha/Turnstile)를 검토합니다(켜면 클라이언트에 토큰 전달 코드가 추가로 필요합니다). **Prevent use of leaked passwords**(유료 플랜)를 켜면 유출된 비밀번호는 "유출된 적 있는 비밀번호입니다"로 거부됩니다.
- 화면 동작
  - 오류는 한국어로만 보여 줍니다(틀린 비밀번호, 이미 가입된 이메일, 약한 비밀번호, 이메일 형식, 요청 제한 등). Auth 서버의 원문은 화면에 나오지 않습니다(`src/cloud-email.mjs`).
  - 이메일 로그인 성공 시 Google과 같이 `activate(replace=true)`로 이 기기 세션을 활성화하고, 다른 기기는 로그아웃됩니다.
  - 처음 로그인한 이메일 계정에 이 기기의 계정 저장이 없고 서버 저장도 없으면, 기기 전용 진행(`goddess-spring-offline-v1`, `goddess-spring-v03` 중 더 앞선 것)을 계정 저장으로 복사해 서버에 올립니다. 원본 키는 지우지 않고, 옮긴 키에는 `<키>-moved-to-account` 표시를 남겨 다른 계정으로 두 번 옮기지 않습니다. 서버에 저장이 이미 있으면 그것이 기록이므로 옮기지 않고(표시도 남기지 않아) 기기 전용 진행은 다른 계정에서 그대로 불러올 수 있습니다.
  - 게스트는 설정 → **이메일 계정 연결**에서 `updateUser({ email, password })`로 같은 사용자를 정식 계정으로 바꿉니다. 사용자 ID와 클라우드 저장이 그대로 이어지고, 연결 직후 토큰을 새로 받고 게임을 다시 불러와, 연결된 계정으로 시작하며 **계정 연결 완료** 안내를 한 번 띄웁니다. Confirm email이 켜져 있으면 확인 메일의 링크를 누른 뒤에 연결이 끝나고, 원래 탭으로 돌아오면 연결을 확인해 다시 불러옵니다. Google 연결도 돌아온 뒤 같은 안내를 띄우고, 실패(`?error_code=identity_already_exists` 등)는 한국어로 알린 뒤 주소에서 지웁니다.
  - 이메일 계정은 게스트가 아니므로(`is_anonymous=false`) 서버 변경 없이 닉네임 등록과 랭킹에 참여합니다.

## 클라이언트 오류 보기 (GS-070)

대시보드 SQL Editor에서 최근 오류를 봅니다. 같은 `message`가 여러 계정에서 나오면 우선 고칩니다.

```sql
select message, app_version, screen, count(*) as accounts, max(created_at) as last_seen, min(stack) as stack
from public.client_errors where created_at > now() - interval '7 days'
group by message, app_version, screen order by accounts desc, last_seen desc limit 50;
```

## 행동 이벤트 보기 (GS-071)

| 이벤트 | `detail` | 언제 |
|---|---|---|
| `first_run` | 없음 | 계정에 저장이 없는 첫 시작 |
| `tutorial_step` | `step`(다음 단계 번호), '안내 건너뛰기'를 누르면 `skip:true` | 초보자 안내 한 단계를 마칠 때. 마지막 단계의 '확인'은 `step:8`(완료)이고 `skip`이 없습니다(#228, v0.1.78까지는 둘 다 `skip:true`) |
| `stage_reach` | `stage` | 처음 도달한 스테이지 |
| `boss_fail` | `stage`, `step`(10 중간·20 스테이지 보스) | 보스 시간 초과 |
| `summon` | `count`, `free`, `best`(최고 등급) | 소환 |
| `offline_claim` | `hours`, `doubled` | 자리 비움 보상 수령 |
| `session_start` | `stage`(최고 스테이지) | 게임 시작, 화면으로 돌아옴 |
| `session_end` | `sec`(세션 길이) | 화면을 떠남(탭 전환·닫기) |
| `shop_pack_view` | 없음 | 별 구슬 꾸러미가 보일 때 — 상점을 '일반' 탭으로 열거나, '동료 스킨'에서 '일반'으로 돌아올 때 (#196) |
| `shop_pack_tap` | `pack`(`small`·`medium`·`large`) | 꾸러미 카드를 누를 때. 결제는 없고 재화도 변하지 않음 (#196) |
| `dungeon_enter` | `kind`(`gold`·`stone`·`shard`), `diff`(단계 번호 또는 난이도 id) | 일일 던전에 도전해 입장권을 쓸 때. 소탕은 넣지 않음 (#228) |
| `dungeon_result` | `kind`, `diff`, `won`, `shield`(보호막이 있는 단계), `broken`(보호막을 깼는지), `sec`(클리어 시간, 반올림 초, 지면 null), `gaveUp` | 일일 던전 도전이 끝났을 때. 샘빛돌 보호막이 난이도에 준 영향을 봄 (#228) |

```sql
-- 스테이지별 도달 계정 수(이탈 구간)
select (detail->>'stage')::int as stage, count(distinct user_id) as accounts
from public.game_events where name = 'stage_reach' group by 1 order by 1;
-- 최근 7일 평균 세션 길이(분)
select round(avg((detail->>'sec')::int) / 60.0, 1) from public.game_events
where name = 'session_end' and occurred_at > now() - interval '7 days';
-- #196: 별 구슬 꾸러미 노출 대비 탭률(%). 3% 이상이면 실제 결제 도입을 검토합니다.
select count(*) filter (where name = 'shop_pack_tap') as taps, count(*) filter (where name = 'shop_pack_view') as views,
  round(100.0 * count(*) filter (where name = 'shop_pack_tap') / nullif(count(*) filter (where name = 'shop_pack_view'), 0), 1) as tap_pct
from public.game_events where name in ('shop_pack_view', 'shop_pack_tap');
```

## 구매 지급 (#230)

결제 연동 전에 지급 경로부터 준비했습니다. 지금은 상점이 아무것도 팔지 않으므로(#196) 운영 중에는 변화가 없습니다.

1. 결제 검증기(나중에 붙일 웹훅) 또는 운영자가 `grant_purchase(계정, 영수증 id, 상품 id, 재화)`로 구매를 기록합니다. 같은 영수증을 다시 넣어도 `granted:false`로 한 번만 지급되고, 다른 계정이 쓴 영수증은 `receipt_used`로 거절됩니다.
2. 게임이 `GET ?operation=purchases`로 받아 `purchase:<영수증 id>` 우편을 넣고, 플레이어가 받으면 재화가 늘어납니다.
3. 저장할 때 `saveFlags`가 그 우편이 기준 스냅숏 이후 새로 받아진 것을 보고 **서버 기록의 금액**만 경제 상한에 더합니다(`creditedPurchases`, `src/rules.js`). 저장 본문에 적힌 금액이나 기록에 없는 영수증은 더하지 않으므로, 재화만 올리거나 우편을 지어낸 저장은 지금처럼 거부됩니다. 구매 목록은 기준 스냅숏에서 받지 않았던 구매 우편이 이번 저장에서 받아졌을 때만 읽습니다.
4. 저장이 들어가면 `mark_purchases_credited`가 그 저장의 서버 시각을 남깁니다. 같은 기준 스냅숏에 대한 다음 저장들(재시도 포함)에는 계속 더하지만, 그 시각보다 나중 스냅숏을 기준으로는 다시 더하지 않습니다. 그래서 받은 우편을 저장에서 지웠다가 다시 받는 식으로 두 번 인정받을 수 없습니다. 저장 기록 복구로 받기 전 시점으로 되돌아간 경우만 한 번 더 받을 수 있습니다(되돌린 만큼 재화도 함께 되돌아감). 시각 기록이 실패하면 저장은 그대로 성공하고 함수 로그에 `mark_purchases_credited failed`가 남습니다. 그 영수증은 다음에 인정되는 저장에서 다시 기록됩니다.

운영자 테스트 지급(SQL Editor):

```sql
select public.grant_purchase('<계정 uuid>', 'test-' || gen_random_uuid(), 'large', '{"star":7000}');
select public.list_purchase_grants('<계정 uuid>');
```

### 첫 세션 퍼널과 D1/D7 (#228)

`first_session_report(시작일, 끝일[, 앱 버전])`은 첫 플레이 날짜(서울 기준)가 기간 안에 있는 **신규 클라우드 계정**을 한 행으로 집계합니다. 모든 수는 계정 수라서 같은 계정의 중복은 빠집니다.

- **신규 계정:** `first_run`을 보낸 계정입니다. 게임은 계정에 저장이 없을 때만 보내므로, 기존 계정이 새 기기에서 들어온 경우는 빠집니다. 가장 이른 `first_run`의 서울 날짜가 0일째이고, 앱 버전을 주면 그 `first_run`의 버전으로 거릅니다. 예전 기기 저장(로그인 없이 이 기기에만 저장하기) 플레이는 이벤트를 보내지 않아 집계에 없습니다. 이제 이 시작 방법은 없습니다(#238).
- **퍼널:** `first_summon` 소환을 한 번이라도 함, `first_boss` 1스테이지 보스를 잡고 2스테이지에 도달, `first_dungeon` 일일 던전에 입장. 기간 제한 없이 지금까지를 셉니다.
- **D1/D7:** 0일째 + 1일 / + 7일에 저장 기록(`activity_days`)이 있으면 복귀입니다. 그날이 서울 기준으로 다 지난 계정만 분모(`d1_eligible`, `d7_eligible`)에 넣어서, 아직 관측 기간을 채우지 못한 계정이 비율을 낮추지 않습니다.
- 행동 이벤트는 90일만 보관하므로 시작일은 최근 90일 안으로 잡습니다. `dungeon_enter`와 `tutorial_step`의 확인·건너뛰기 구분은 #228이 배포된 버전부터 정확합니다. 그 전에 시작한 계정은 `first_dungeon`이 0으로 나옵니다.

```sql
-- 최근 30일 신규 계정의 퍼널과 D1/D7(%)
select *, round(100.0 * first_summon / nullif(new_accounts, 0), 1) as summon_pct,
  round(100.0 * first_boss / nullif(new_accounts, 0), 1) as boss_pct,
  round(100.0 * first_dungeon / nullif(new_accounts, 0), 1) as dungeon_pct,
  round(100.0 * d1_returned / nullif(d1_eligible, 0), 1) as d1_pct,
  round(100.0 * d7_returned / nullif(d7_eligible, 0), 1) as d7_pct
from public.first_session_report((now() at time zone 'Asia/Seoul')::date - 30, (now() at time zone 'Asia/Seoul')::date);
-- 특정 버전으로 시작한 계정만: 세 번째 인자에 앱 버전
select * from public.first_session_report('2026-12-03', '2026-12-31', '0.1.80');
-- 튜토리얼: 마지막 '확인'으로 끝낸 계정과 건너뛴 계정(#228 배포 이후 기록만, 날짜는 배포일로 바꿉니다)
select count(distinct user_id) filter (where detail->>'skip' is null and (detail->>'step')::int = 8) as finished,
  count(distinct user_id) filter (where detail->>'skip' = 'true') as skipped
from public.game_events where name = 'tutorial_step' and occurred_at >= '2026-12-03';
```

## 배포 후 확인

시크릿 창에서 게스트로 플레이해 「클라우드 저장됨」을 확인합니다. 게임 탭 콘솔에서 잘못된 저장을 보내면 422가 나와야 합니다(데이터는 바뀌지 않음).

```js
const k = Object.keys(localStorage).find(k => /^sb-.*-auth-token$/.test(k));
const token = JSON.parse(localStorage.getItem(k)).access_token;
const r = await fetch(__CLOUD_CONFIG.url + '/functions/v1/save', { method: 'POST',
  headers: { Authorization: 'Bearer ' + token, apikey: __CLOUD_CONFIG.key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ base_revision: 0, save_ver: 5, data: { ver: 5, gold: -1 } }) });
console.log(r.status, await r.json());   // 422 invalid_game_data
```

이메일 로그인은 새 주소로 가입 → 새로고침 후 그대로 게임에 들어가는지 → 로그아웃 후 틀린 비밀번호의 한국어 오류 → 재설정 메일 링크로 새 비밀번호 설정까지 확인합니다.

랭킹은 Google 또는 이메일 계정으로 로그인해 트로피 버튼 → 닉네임 등록 후, 다음 클라우드 저장 때 내 순위가 보이는지 확인합니다.

롤백은 [DEPLOY.md](../DEPLOY.md)의 '롤백'을 봅니다.

## 로컬 검증

`npm run check -- --node`가 아래 Node 테스트를 모두 돌립니다.

- `npm run test:cloud`: 클라우드 동기화와 `save` 핸들러(랭킹 포함)
- `npm run test:rules`: 능력치·전투력·닉네임 규칙, 재화 증가 상한(`economyViolation`), 수치표
- `npm run test:balance`: 몬스터 스케일링과 기획서 §13 밸런스 시나리오
- SQL 테스트는 Docker Postgres에 최소 `auth` 스키마(`auth.users`, `auth.sessions`, `auth.uid()`, `auth.jwt()`, `anon`·`authenticated`·`service_role` 역할)를 만든 뒤 마이그레이션을 순서대로 적용하고 `tests/*.sql`을 실행합니다. 그대로 실행할 수 있는 파일은 `active_session.sql`, `activity_days.sql`, `economy_flag.sql`, `leaderboard.sql`(임시 닉네임 포함), `save_history.sql`, `save_rate_limit.sql`, `client_errors.sql`, `game_events.sql`, `first_session_report.sql`, `purchase_grants.sql`입니다. 같은 계정으로 연달아 저장하는 테스트는 저장 간격 제한(#92, 2초)을 넘기려고 `saves.server_saved_at`을 1분 앞당긴 뒤 다시 저장합니다. `cloud_save.sql`만 세션 도입 전에 지워진 5인자 `write_game_save`를 호출해서, 전체 마이그레이션 뒤에는 `ON_ERROR_STOP`으로 중단됩니다(고쳐야 함).

## 남은 일

- 치팅 방지 강화: 강화 단계 타당성(강화 비용표가 `src/game-data.js`에 있어 서버가 아직 못 씀), 랭킹 캐시, 메달, 시즌, 익명 가입 CAPTCHA (#92). 재화 증가 상한(`economyViolation`, #67, 3배 이상은 거절 GS-006), 계정별 저장 간격 제한(2초, `write_game_save`가 `429`), 진행 속도·훈련 비용 검사(기록만)는 들어가 있습니다.
- 저장 기록 복구 화면과 게스트 계정 연결 권유 (#91), 이전 기기의 미동기화 진행을 서버에 보류 저장하는 흐름
- Apple 로그인, 유료 재화의 서버 권위 처리(결제 도입 시)
