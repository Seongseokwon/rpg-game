# 클라우드 저장 기반 (#34)

이 코드는 첫 단계의 서버 저장 기반이며 아직 게임에 연결하거나 배포하지 않았습니다. 게스트 가입, Google 계정 연결, 새 기기 로그인 시 기존 기기 로그아웃, 오프라인 동기화, 충돌 해결과 랭킹은 후속 작업입니다. 테스트 모드로 만들어진 기존 저장을 구별할 신뢰할 만한 표식이 없으므로 자동 업로드하지 않습니다.

- `migrations/20261124000000_cloud_save.sql`: 사용자별 읽기 RLS, 서비스 역할 전용 원자적 저장 함수와 이전 버전 백업.
- `functions/save/`: 검증된 Supabase 인증 사용자의 GET/POST 저장 API. `GET`에는 클라이언트 `save_ver` 쿼리가 필요하고 POST에는 `base_revision`, `save_ver`, `data`, 선택적 `device_id`가 필요합니다. 버전 충돌 시 409를 반환합니다.
- `GAME_ALLOWED_ORIGIN`은 배포 환경에서 명시합니다. `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`는 서버 런타임 환경에서 제공해야 합니다. 서비스 역할 키는 브라우저나 저장소에 넣지 않습니다.

## 검증

- `node --test supabase/tests/save_handler.test.mjs`
- `CHROME=/usr/bin/chromium python3 src/check-cloud-prep.py`
- 로컬 Supabase 데이터베이스에서 마이그레이션 적용 후 `supabase/tests/cloud_save.sql` 실행. 테스트는 `auth.users`에 두 테스트 UUID를 추가하므로 빈 로컬 테스트 DB에서만 실행합니다.

## 서비스 공개 전 남은 일

클라이언트 게임 로직은 여전히 신뢰할 수 없으며 이 저장 API는 서버 권위 경제나 치팅 방지를 제공하지 않습니다. 저장 스냅샷과 클라이언트 시각은 랭킹에 사용하면 안 됩니다. 세션 전환 및 미동기화 데이터 처리, 백업 보존·삭제 정책, 요청 제한, 입력·게임 상태 검증, Supabase 실환경의 통합 및 RLS 테스트를 완료하기 전에는 외부에 배포하지 않습니다. 새 기기 로그인 시 기존 기기 로그아웃 정책은 서버에서 이전 세션의 쓰기를 차단해야 하며, 단순히 클라이언트 로그아웃 이벤트만 보내서는 충분하지 않습니다.

## 확정된 운영 방향

현재 배포 주소는 `https://pink-island-eight.vercel.app/`이며 Google 연결을 먼저 지원하고 Apple은 계정 준비 후 추가합니다. 게스트와 테스트 데이터는 랭킹에서 제외합니다. 새 기기 로그인 시 기존 기기는 로그아웃하며, 기존 기기의 미동기화 상태는 가능하면 로컬에 보존해 다시 로그인할 때 서버 진행과 비교 후 사용자가 선택합니다. 오프라인 기기의 저장소가 삭제되면 서버에 전달되지 않은 데이터는 복구할 수 없습니다. 이 정책은 아직 구현되지 않았습니다.

## 동기화 대기열 (미연결)

`src/cloud-sync.mjs`는 네트워크 장애나 409 충돌 시 로컬에 저장 스냅샷을 보존합니다. 서버로 보내는 동안 새 진행이 생기면 이전 응답이 새 데이터를 지우지 않으며, 대기열과 revision은 프로젝트·계정별로 분리됩니다. 로그인 세션에 묶인 `accountId`와 access token을 함께 전달해야 합니다. 서버 저장 복구·로그아웃·충돌 해결 UI에 아직 연결하지 않았으므로 기존 게임 저장을 자동 업로드하지 않습니다. 이전 테스트 저장을 구분할 신뢰 가능한 이력이 없어 서버 이전 정책 역시 별도로 처리해야 합니다.

대기열 회귀 검사는 `node --test tests/cloud-sync.test.mjs`로 실행합니다. 기존 기기 로그아웃 정책은 서버 세션 제어를 포함해 구현하기 전까지 활성화하지 않습니다.

## 대시보드에서 개발 환경 설정

1. SQL Editor에서 `migrations/20261124000000_cloud_save.sql`을 실행합니다. 기존 테이블이 없는 새 개발 프로젝트에서만 최초 1회 실행하도록 작성돼 있습니다.
2. Edge Functions의 Secrets에서 `GAME_ALLOWED_ORIGIN`을 `https://pink-island-eight.vercel.app`으로 설정합니다.
3. Edge Functions 편집기에서 `save` 함수를 생성하고 `dashboard/save.ts` 내용을 붙여 넣어 배포합니다. 이 파일은 `python3 supabase/prepare-dashboard.py`로 원본 함수에서 생성합니다.
4. Authentication에서 익명 로그인을 활성화합니다. Google 로그인은 OAuth 클라이언트를 별도로 설정해야 합니다.

프로덕션 서비스를 공개하기 전, 요청 제한·인증 남용 방지·게임 상태 검증·백업 보존 정책과 세션 강제 종료를 구현하고 Supabase 실제 환경에서 보안 및 통합 테스트를 완료해야 합니다. 실제 게임은 아직 이 함수에 연결되지 않습니다.
