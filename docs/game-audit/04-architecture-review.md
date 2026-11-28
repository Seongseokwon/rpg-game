# 04. 코드와 아키텍처 리뷰

표기: **[확인]** 코드를 읽거나 실행해서 확인 · **[잠재]** 가능성이 있는 위험. 난이도는 S(1일 이하), M(2~5일), L(1주 이상)입니다.

## 1. 구조 요약

- **하나의 전역 스코프** [확인]
  - `src/game/NN-*.js`를 이어 붙여 클래식 스크립트 하나로 실행합니다(`src/game-source.mjs:1-23`).
  - 전역 상태는 다음과 같습니다.
    - `let S = defaultState()`: 저장 대상(`00-core.js:245`)
    - `const battle = {…}`: 휘발 상태(`10-battle.js:3`)
    - 그 밖의 최상위 `let` 29개
  - `rules`와 `game-data`는 `Object.assign(window, …)`로 전역에 펼칩니다(`vite-main.js`).
  - 로드 순서는 파일 이름 번호로만 보장됩니다.
- **잘 분리된 부분** [확인]
  - `src/rules.js`는 DOM 없는 순수 함수이고, 순수성 테스트가 있습니다. 서버(`supabase/functions/save/handler.mjs`)가 같은 파일을 import합니다.
  - `src/cloud-sync.mjs`는 `fetch`와 `storage`를 주입받는 순수 프로토콜입니다.
  - `src/sfx.js`는 WebAudio와 진동을 격리합니다.

## 2. 관점별 평가

| 관점 | 평가 | 근거 |
|---|---|---|
| 관심사 분리 | 부분적 | 규칙과 수치는 분리됨. 도메인 행위(소환, 강화, 보상)는 UI와 섞임 |
| 로직과 UI의 결합 | 높음 | `pull()`(`50-skills-summon.js:248`)이 재화 차감, 난수, `showGachaResult`(innerHTML), `save()`, `renderUI()`를 모두 함. 전투 코드가 `toast`, `renderUI`, `sfx`, `document.getElementById`를 직접 부름(`10-battle.js:307, 351, 375, 866-881`). `grantOffline`이 보상 계산과 모달 표시를 함께 함(`60-idle-mail-rank.js:30`) |
| 상태 관리 | 단순하지만 위험 | 전역 `S` 하나를 어디서든 변경. 규모(1인)에는 맞지만 테스트와 이식이 어려움 |
| 모듈 의존성 | 암묵적 | import 그래프가 없음 |
| 코드 중복과 하드코딩 | 일부 | 소환 비용 `n===10?1000:100`(`50-skills-summon.js:249`). 전직 비용 2000/8000과 해금 스테이지 10/20이 3곳에 반복(`30-ui.js:79, 591-592, 628`). `regionName`의 20/40 경계(`00-core.js:372`) |
| 복잡도 | 높음 | `draw` 427줄(`20-render.js:83`), `updateBattle` 183줄(`10-battle.js:975`), `bind` 165줄(`80-input-loop.js:1`), `renderPartyPane` 79줄, `load` 59줄 |
| 데이터 중심 설계 | 좋음 | 강화표, 소환 확률, 웨이브 구성, 보상, 영웅, 스킨이 테이블. 영웅 추가 절차가 README에 문서화됨 |
| 타입 안정성 | 없음 | 순수 JS. `validGameData`(서버)가 사실상의 스키마 |
| 예외 처리 | 혼재 | `JSON.parse` 보호, 아트 로딩 타임아웃, fetch 10초 중단은 좋음. main #103에서 전역 오류 처리기와 오류 시 저장 중단이 추가됨(GS-002). `save()`는 여전히 모든 예외를 무시함(GS-001) |
| 비동기 | 대체로 양호 | `startGame()`이 떠 있는 Promise라 실패하면 빈 화면이 됨 [잠재] |
| 메모리 누수 | 발견 못 함 | 파티클, 플로트, 전리품 배열이 매 프레임 정리됨(`10-battle.js:1101-1155`). 리스너는 `bind()`에서 한 번만 등록 [확인] |
| 불필요한 렌더링 | 있음 | 약 15Hz `renderUI`가 일부 영역의 innerHTML을 무조건 다시 씀. `renderTutor`가 매 틱 레이아웃을 강제로 계산함(05·06 문서, GS-048) |
| 타이머·루프 | 양호 | rAF, `dt` 상한 50ms(따라잡기 없음 — 방치형에 올바름). `setInterval` 저장 5초, 방치 상자 1초. 숨김 탭에서 `lastSeen`이 갱신되는 문제는 GS-004 |
| 저장 정합성 | 양호, 일부 공백 | 아래 §3 |
| 테스트 가능성 | 규칙은 높음, 행위는 낮음 | 전투와 오프라인 로직은 브라우저(`__gs`) 없이는 테스트 불가 |

## 3. 저장 시스템 (save-systems Skill 기준으로 점검)

| 기준 | 현재 | 판정 |
|---|---|---|
| 정수 버전 표기 | `SAVE_VER = 5`(`rules.js:449`), 더 새 버전의 저장은 거부(`saveTooNew`) | ✅ |
| 객체가 아닌 데이터 저장 | `S`는 순수 JSON | ✅ |
| 원자적 쓰기, 직전 정상본 보존 | `localStorage.setItem`은 키 단위로 원자적. **직전 정상본(.bak)은 남기지 않음**. 손상됐을 때만 `-corrupt-<ts>`로 백업. 클라우드에는 서버 스냅숏 10개 | △ |
| 단계별 마이그레이션 | `SAVE_MIGRATIONS` 0~4가 모두 항등 함수이고, 실제 정규화는 `load()` 안에 흩어져 있음(`00-core.js:265-325`) | ❌ GS-009 |
| 실패 시 플레이어에게 알림 | `save()`의 `catch (e) {}`(`00-core.js:262`) | ❌ GS-001 |
| 버전별 픽스처 테스트 | 없음 | ❌ GS-009 |
| 클라이언트 저장을 경제 권한으로 신뢰하지 않음 | 서버가 경제 상한을 검사하지만 **표시만 하고 거부하지 않음**(`handler.mjs:212-217`) | △ GS-006 |
| 다중 탭 | 잠금 없음(`BroadcastChannel`, `navigator.locks`, `storage` 이벤트 모두 없음) | ❌ GS-003 |
| 손상 백업 정리 | `-corrupt-*`가 무제한으로 쌓임 | △ GS-010 |
| 크기 | 64KB를 넘으면 업로드를 거부하고 '오프라인'으로 표시(`cloud-sync.mjs:61`, `cloud-runtime.js:191`) | △ GS-008 |
| 클라우드 동시성 | 리비전 낙관적 잠금, 대기열, keepalive, 409 충돌 대화상자, 진 쪽 백업 | ✅ |
| 세션 확인 비용 | 15초마다 저장 전체를 GET, 숨김 탭에서도 실행(`cloud-runtime.js:410-415`, `handler.mjs:192-196`) | △ GS-007 |

## 4. 주요 문제 상세

| ID | 원인 | 영향 범위 | 개선 방법 | 난이도 |
|---|---|---|---|---|
| GS-001 | 빈 catch | 용량 초과나 사생활 보호 모드에서 진행이 조용히 사라짐 | 실패하면 플래그를 세우고 HUD에 경고를 상시 표시. 로컬이 실패해도 `__cloudStage`는 시도 | S |
| GS-002 | (분석 시점) 전역 오류 처리기 없음 | main #103으로 해결: 오류가 나면 저장을 멈추고 새로고침 안내 | 남은 일은 서버 수집(GS-070) | — |
| GS-003 | 탭 간 조정 없음 | 오프라인 보상 이중 수령, 저장 덮어쓰기, 거짓 충돌 대화상자 | `navigator.locks.request('gs-save', {ifAvailable:true})`로 두 번째 탭을 막고 안내 | S~M |
| GS-004 | 숨김 중에도 `setInterval(save)`가 `lastSeen` 갱신 | 데스크톱 백그라운드 탭의 보상이 방치 상자뿐 | 숨김 중에는 `lastSeen`을 갱신하지 않음. 숨길 때 한 번 찍고, 다시 보일 때 정산 | S |
| GS-009 | 마이그레이션이 이름뿐 | 형식 변경을 검증할 수 없음 | `load()`의 정규화를 번호 붙은 마이그레이션으로 옮기고, 버전별 픽스처 테스트 추가 | M |
| GS-060 | 연결 스크립트 + 로직·UI 혼재 | 단위 테스트와 Unity 이식이 어려움 | 도메인 함수가 결과 객체를 반환하고 UI가 그리게 함. `pull`, `enhance`, `idleReward`, `farmStepForOffline`부터 시작 | M (점진적) |
| GS-061 | 거대 함수 | 리뷰와 회귀가 어려움 | **웹에서는 손대지 않음**(Unity에서 재작성). 꼭 고쳐야 할 때만 부분 분리 | — (웹 전용 부채) |
| GS-062 | 수치 하드코딩 | 밸런스를 바꿀 때 누락 | `game-data.js`나 `rules.js`로 이동 | S |
| GS-063 | `localStorage`와 `Date.now()`를 직접 사용, `gameNow()`와 혼재 | 시계와 저장소 교체(테스트, Unity)가 어려움 | 저장소 어댑터 1개와 시계 1개로 모음 | S |
| 운영 빌드 테스트 진입점 제거 | `vite.config.mjs:85-91`의 문자열 치환. 표식이 없으면 throw | 실패하면 `?test`로 골드 1억 | `check-cloud-prep`이 확인한다고 README에 적혀 있음(직접 확인은 [미확인]) | — |

## 5. Unity 전환을 위한 분리도

| 요소 | 현재 분리도 | 위치 | 비고 |
|---|---|---|---|
| Game Domain Logic | **중** | 규칙은 `rules.js`(순수). 행위는 `10/40/50/60/70/75`에 UI와 섞임 | 이식 전에 행위를 순수 함수로 추출하면 C# 포팅이 쉬워짐 |
| Game State | **중** | `S`(JSON, 직렬화 가능)와 `battle`(휘발) | 저장 스키마는 그대로 C# 클래스로 옮길 수 있음 |
| Game Data | **상** | `rules.js` 상수, `game-data.js`, `art-map.json` | JSON으로 내보내면 그대로 사용 가능 |
| Rendering | 하(웹 전용) | `20-render.js`, `21-meteor.js`, `22-forest-king.js` | 재작성. 연출 규칙(포즈 트윈 값)만 참고 |
| UI | 하(웹 전용) | `30-ui.js`, `55-shop-tabs.js`, `game.css`, `shell.html` | 재작성. 정보 구조와 문구는 재사용 |
| Input | 중 | `80-input-loop.js` `bind()` | 탭과 길게 누르기뿐이라 재작성 비용이 낮음 |
| Platform Dependencies | 중 | `sfx.js`, `cloud-*.js`, `localStorage`, `visibilitychange`, `version.json` | 서버 프로토콜은 재사용, 클라이언트는 재작성 |

**결론**: 이식 전에 꼭 해 둘 작업은 '도메인 행위의 순수 함수화'(GS-060)와 'rules → JSON/C# 상수 생성'(GS-080, 07 문서)입니다. 렌더링과 UI 리팩터링은 웹에서 하지 않습니다.
