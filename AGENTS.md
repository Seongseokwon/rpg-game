# 여신의 샘 에이전트 안내

이 저장소는 세로 모드 모바일 웹 방치형 RPG입니다. 게임 이름은 여신의 샘입니다.

## 작업 규칙

- 변경은 기능 브랜치와 Pull Request로만 올립니다. `main`에는 직접 푸시하지 않습니다.
- PR을 병합하지 않습니다. 병합은 저장소 주인이 합니다.
- 게임 소스를 바꾸면 `python3 src/pack.py`로 `index.html`을 다시 만듭니다.
- 관련된 `src/check-*.py` 검사를 실행하고, 결과를 PR에 적습니다. 현재 검사는 `check-agreed`, `check-cloud-email`, `check-dungeon`, `check-enhance`, `check-fixes`, `check-gacha`, `check-idle`, `check-missions`, `check-relayout`, `check-summon`, `check-train`, `check-update`, `check-vite`입니다. Node 테스트 `npm run test:cloud`, `npm run test:rules`, `npm run test:balance`도 함께 돌립니다. 밸런스 수치를 바꾸면 `npm run balance -- --write`로 스냅숏을 갱신하고, 바뀐 표를 PR에 적습니다.
- 능력치·전투력·닉네임 규칙, 몬스터 스케일링·보스·경험치 규칙과 영웅·스킨·훈련 데이터는 `src/rules.js`에 있고, 서버(`supabase/functions/save`)도 같은 파일을 씁니다. 이 파일을 바꾸면 PR에 Edge Function 재배포가 필요하다고 적습니다.
- 앱 버전은 `package.json`의 `version` 하나로 관리합니다(SemVer). 저장 형식 버전 `SAVE_VER`와는 따로 올립니다. 강제 업데이트와 최저 지원 버전은 `src/rules.js`의 `FORCE_UPDATE`, `MIN_CLIENT_VERSION`에 있습니다. 규칙은 `README.md`의 '버전과 업데이트'를 따릅니다.
- 요청하지 않은 기능은 넣지 않습니다.
- 저장 데이터 형식을 함부로 바꾸거나, 기존 진행 상황을 지워서는 안 됩니다.
- UI 문구는 자연스러운 한국어로 작성합니다.
- 화면은 세로 모바일 웹에 맞춰, 실제 게임처럼 보이도록 만듭니다.

빌드와 검사의 자세한 방법은 `README.md`를, 이슈 작성과 에이전트 호출 방법은 `.github/ISSUE_GUIDE.md`를 참고하세요.
