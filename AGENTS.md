# 여신의 샘 에이전트 안내

이 저장소는 세로 모드 모바일 웹 방치형 RPG입니다. 게임 이름은 여신의 샘입니다.

## 작업 규칙

- 변경은 기능 브랜치와 Pull Request로만 올립니다. `main`에는 직접 푸시하지 않습니다.
- PR을 병합하지 않습니다. 병합은 저장소 주인이 합니다.
- 빌드는 Vite 하나입니다(`npm run build`, 검사·PR 미리보기용 `npm run build:device`). 빌드 결과를 커밋하지 않습니다.
- `npm run check`로 Node 테스트, 두 Vite 빌드, Playwright 검사(`src/check-*.py`)를 한 번에 돌리고 결과를 PR에 적습니다. 일부만 돌릴 때는 `npm run check -- idle train`처럼 이름을 붙입니다. 새 검사를 만들면 `scripts/check.mjs`의 `CHECKS`에 추가합니다. 밸런스 수치를 바꾸면 `npm run balance -- --write`로 스냅숏을 갱신하고, 바뀐 표를 PR에 적습니다.
- 능력치·전투력·닉네임 규칙, 몬스터 스케일링·보스·경험치 규칙, 영웅·스킨·훈련 데이터, 재화 보상표와 서버의 재화 증가 상한(`economyViolation`)은 `src/rules.js`에 있고, 서버(`supabase/functions/save`)도 같은 파일을 씁니다. 이 파일이나 `supabase/`를 바꾸면 PR에 서버 변경이 있다고 적습니다. main에 병합되면 release 워크플로가 마이그레이션과 함수를 클라이언트보다 먼저 자동 배포합니다(`DEPLOY.md`).
- 앱 버전은 `package.json`의 `version` 하나이고(SemVer), main에 병합될 때마다 release 워크플로가 자동으로 올립니다. PR에서 직접 바꾸지 않습니다. 정식 런칭 전이라 `0.x`이고, 기본은 patch, 큰 콘텐츠는 PR 라벨 `release:minor`입니다. `release:major`(1.0.0)는 정식 런칭 때만 씁니다. 저장 형식 버전 `SAVE_VER`와는 따로입니다. 강제 업데이트와 최저 지원 버전은 `src/rules.js`의 `FORCE_UPDATE`, `MIN_CLIENT_VERSION`에서 사람이 정하고, `FORCE_UPDATE`는 한 번 배포된 뒤 다음 배포에서 자동으로 꺼집니다. 규칙은 `DEPLOY.md`를 따릅니다.
- 요청하지 않은 기능은 넣지 않습니다.
- 저장 데이터 형식을 함부로 바꾸거나, 기존 진행 상황을 지워서는 안 됩니다.
- UI 문구는 자연스러운 한국어로 작성합니다.
- 화면은 세로 모바일 웹에 맞춰, 실제 게임처럼 보이도록 만듭니다.

빌드와 검사는 `README.md`를, 배포·환경 변수·롤백은 `DEPLOY.md`를, 이슈 작성과 에이전트 호출 방법은 `.github/ISSUE_GUIDE.md`를 참고하세요.
