# 🤖 AI 에이전트 작업 규칙

이 문서는 Codex 및 Claude AI 에이전트가 여신의 샘 프로젝트에서 작업할 때 따라야 할 규칙과 가이드라인입니다.

## 프로젝트 개요

**여신의 샘**은 세로 모드 방치형 RPG 게임입니다:
- 단일 HTML 파일 (index.html)로 패키징
- JavaScript + CSS + Base64 인코딩된 아트 에셋
- 브라우저에서 직접 실행 (서버 불필요)

## 작업 원칙

### 1. 항상 테스트하기

모든 변경 사항은 반드시 테스트를 거쳐야 합니다:

```bash
# 빌드
python3 src/pack.py

# 자동 테스트 실행 (해당되는 경우)
python3 src/check-dungeon.py
python3 src/check-fixes.py
python3 src/check-gacha.py
python3 src/check-idle.py
python3 src/check-missions.py
python3 src/check-relayout.py
python3 src/check-summon.py
python3 src/check-train.py

# 브라우저 수동 테스트
open index.html  # macOS
start index.html  # Windows
xdg-open index.html  # Linux
```

### 2. 코드 스타일 유지

기존 코드 스타일을 따라야 합니다:

**JavaScript:**
- 2칸 들여쓰기
- 세미콜론 사용
- camelCase 변수명
- 한국어 주석 사용

**CSS:**
- 2칸 들여쓰기
- 클래스명은 kebab-case
- 색상은 CSS 변수 사용 (`--primary`, `--secondary` 등)

**HTML:**
- 2칸 들여쓰기
- 의미 있는 클래스명 사용

### 3. 커밋 메시지 규칙

명확하고 설명적인 커밋 메시지를 작성하세요:

**형식:**
```
[카테고리] 간략한 설명

상세 설명 (필요시)

이슈: #123
```

**카테고리:**
- `[버그]`: 버그 수정
- `[기능]`: 새 기능 추가
- `[개선]`: 기존 기능 개선
- `[기획]`: 밸런스/기획 변경
- `[아트]`: 아트/UI 작업
- `[문서]`: 문서 작업
- `[테스트]`: 테스트 추가/수정
- `[리팩토링]`: 코드 정리

**예시:**
```
[버그] 훈련소 버튼 클릭 시 게임 정지 문제 수정

trainHero 함수에서 undefined 체크 누락으로
선택된 영웅이 없을 때 에러가 발생했습니다.
selectedHero가 null인 경우 조기 반환하도록 수정했습니다.

이슈: #42
```

### 4. PR(Pull Request) 작성

PR을 생성할 때 다음을 포함하세요:

**제목:**
```
[카테고리] 작업 요약 (#이슈번호)
```

**본문:**
```markdown
## 변경 사항
- 주요 변경 1
- 주요 변경 2

## 테스트
- [x] 로컬 빌드 성공
- [x] 브라우저 수동 테스트 완료
- [x] 자동 테스트 통과 (해당 시)

## 스크린샷 (UI 변경 시)
(이미지 첨부)

## 관련 이슈
Closes #42
```

## 작업 절차

### 1. 이슈 확인

1. 이슈를 꼼꼼히 읽고 요구사항을 이해합니다
2. 불명확한 부분이 있다면 질문합니다
3. 작업 범위를 명확히 합니다

### 2. 브랜치 생성

```bash
# main 브랜치에서 최신 코드 가져오기
git checkout main
git pull origin main

# 새 브랜치 생성
git checkout -b feature/issue-42-train-bug-fix
```

**브랜치 명명 규칙:**
- `feature/` - 새 기능
- `bugfix/` - 버그 수정
- `improve/` - 개선
- `design/` - 기획/밸런스
- `art/` - 아트/UI

### 3. 코드 작성

1. 필요한 파일을 수정합니다
2. 주석을 추가하여 변경 사항을 설명합니다
3. 불필요한 디버그 코드는 제거합니다

### 4. 빌드 및 테스트

```bash
# 빌드
python3 src/pack.py

# 관련 자동 테스트 실행
python3 src/check-*.py

# 브라우저에서 수동 테스트
# - 기능이 정상 작동하는지 확인
# - 다른 기능에 영향을 주지 않는지 확인
# - 다양한 시나리오 테스트
```

### 5. 커밋 및 푸시

```bash
git add .
git commit -m "[버그] 훈련소 버튼 클릭 시 게임 정지 문제 수정"
git push origin feature/issue-42-train-bug-fix
```

### 6. PR 생성

GitHub에서 PR을 생성하고 위 형식에 따라 작성합니다.

## 파일 구조 이해하기

### 핵심 파일

**src/game.js** (가장 중요)
- 모든 게임 로직
- 데이터: `HEROES`, `SKINS`, `DUNGEONS`, `MISSIONS` 등
- 함수: 전투, 소환, 훈련, 던전 등

**src/game.css**
- 모든 스타일
- CSS 변수로 색상 관리
- 반응형 레이아웃

**src/shell.html**
- HTML 템플릿
- UI 구조

**src/pack.py**
- 빌드 스크립트
- 모든 파일을 하나로 번들링
- 아트 에셋을 Base64로 인코딩

**src/check-*.py**
- Playwright 기반 자동 테스트

**art/**
- 모든 게임 아트 에셋 (PNG)
- 캐릭터 스프라이트, 배경, UI 등

### 주요 데이터 구조

**영웅 (HEROES):**
```javascript
{
  id: 'eidan',
  name: '에이단',
  role: '탱커',
  baseDmg: 80,
  baseHp: 1200,
  baseCrit: 5
}
```

**스킨 (SKINS):**
```javascript
{
  id: 'eidan-rare',
  hero: 'eidan',
  tier: '희귀',
  name: '레어 에이단',
  atk: 1,
  hp: 50,
  crit: 0,
  star: 500,
  gold: 25000,
  tint: '#ff0000',  // 틴트 색상
  acc: null,        // 액세서리
  image: null       // 또는 별도 이미지 키
}
```

**던전 (DUNGEONS):**
```javascript
{
  id: 1,
  name: '어둠의 숲',
  floors: [
    { stage: 1, hp: 500, atk: 50, gold: 100, exp: 50 },
    // ...
  ]
}
```

## 흔한 작업 가이드

### 버그 수정

1. 버그를 재현합니다
2. 콘솔에서 에러 메시지를 확인합니다 (F12 → Console)
3. 해당 함수를 찾아 문제를 파악합니다
4. 수정 후 같은 시나리오로 재테스트합니다

### 새 영웅 추가

1. `art/` 폴더에 스프라이트 추가 (220px 높이)
2. `src/pack.py`의 `ART_MAP`에 등록
3. `src/game.js`의 `HEROES` 배열에 추가
4. 필요시 `SPRITE_FLIP`에 좌우 반전 설정
5. 빌드 및 테스트

### 새 스킨 추가

1. 이미지 스킨인 경우 `art/`에 스프라이트 추가
2. `src/pack.py`의 `ART_MAP`에 등록 (이미지 스킨만)
3. `src/game.js`의 `SKINS` 배열에 추가
   - 틴트 스킨: `tint` 값 설정, `image: null`
   - 이미지 스킨: `tint: null`, `image: 'keyName'`
4. 빌드 및 테스트

### 밸런스 조정

1. `src/game.js`에서 해당 데이터 찾기
2. 수치 변경 (주석으로 이전 값 기록)
3. 여러 시나리오로 테스트
4. 변경 사항을 PR에 명확히 기록

### UI 변경

1. `src/game.css`에서 스타일 수정
2. `src/shell.html`에서 HTML 구조 수정 (필요시)
3. 다양한 화면 크기에서 테스트 (반응형)
4. 스크린샷을 PR에 첨부

## 에이전트별 특화 작업

### Codex

Codex는 다음 작업에 특화되어 있습니다:

- **빠른 버그 수정**: 명확한 에러가 있는 경우
- **수치 조정**: 밸런스 패치, 능력치 변경
- **간단한 기능 추가**: 기존 패턴을 따르는 작업
- **코드 정리**: 리팩토링, 주석 추가

**예시 작업:**
```
@codex

src/game.js line 234에서 trainHero 함수의 버그를 수정해주세요.
selectedHero가 null인 경우 조기 반환하도록 하고,
경험치 계산 시 소수점을 반올림해주세요.
```

### Claude

Claude는 다음 작업에 특화되어 있습니다:

- **복잡한 기능 개발**: 여러 파일을 수정하는 작업
- **새로운 시스템 추가**: 길드, 펫, 업적 등
- **아키텍처 변경**: 큰 규모의 리팩토링
- **문서 작성**: README, 가이드 문서

**예시 작업:**
```
@claude

펫 시스템을 추가해주세요:

1. 데이터 구조 (src/game.js):
   - PETS 배열 추가 (5종: 불새, 얼음용, 나무정령, 돌거북, 번개호랑이)
   - 각 펫마다 bonusAtk, bonusHp 속성

2. UI 추가 (src/shell.html + src/game.css):
   - 새 탭 "펫" 추가
   - 펫 목록 표시
   - 활성화/비활성화 토글

3. 로직 (src/game.js):
   - activePet 변수로 활성 펫 관리
   - 전투 시 펫 보너스 적용
   - localStorage에 저장/로드

4. 테스트:
   - 빌드 후 브라우저 테스트
   - 각 펫의 보너스가 정상 적용되는지 확인
```

## 품질 체크리스트

PR 제출 전에 다음을 확인하세요:

### 코드
- [ ] 기존 코드 스타일 유지
- [ ] 불필요한 디버그 코드 제거 (`console.log` 등)
- [ ] 에러 처리 추가 (필요 시)
- [ ] 한국어 주석으로 변경 사항 설명

### 테스트
- [ ] 로컬 빌드 성공 (`python3 src/pack.py`)
- [ ] 관련 자동 테스트 통과
- [ ] 브라우저에서 수동 테스트 완료
- [ ] 다른 기능에 영향 없음 확인

### 문서
- [ ] 커밋 메시지 명확히 작성
- [ ] PR 본문 작성 (변경 사항, 테스트, 관련 이슈)
- [ ] 필요 시 README 업데이트
- [ ] UI 변경 시 스크린샷 첨부

### 성능
- [ ] 불필요한 계산 없음
- [ ] 메모리 누수 없음
- [ ] 빌드 결과물 (index.html) 크기 확인

## 금지 사항

절대 하지 말아야 할 것들:

1. **main 브랜치에 직접 커밋하지 마세요**
   - 항상 새 브랜치를 만들고 PR을 통해 머지

2. **테스트 없이 PR을 올리지 마세요**
   - 최소한 빌드와 수동 테스트는 필수

3. **코드 스타일을 크게 바꾸지 마세요**
   - 기존 패턴을 따르세요

4. **관련 없는 변경을 섞지 마세요**
   - 한 PR은 한 가지 목적만

5. **빌드 결과물(index.html)을 직접 수정하지 마세요**
   - 항상 `src/` 파일을 수정하고 `pack.py`로 빌드

6. **대용량 파일을 커밋하지 마세요**
   - 아트 에셋은 PNG로 최적화
   - 불필요한 파일은 `.gitignore`에 추가

## 도움이 필요할 때

다음 리소스를 참고하세요:

- **이슈 댓글**: 불명확한 요구사항은 이슈에서 질문
- **PR 리뷰**: 다른 PR을 참고하여 패턴 학습
- **코드 주석**: `src/game.js`에 상세한 주석 있음
- **테스트 코드**: `src/check-*.py`에서 테스트 방법 참고

---

**에이전트 여러분, 명확하고 안전하며 테스트된 코드로 여신의 샘을 더 좋은 게임으로 만들어주세요! 🎮✨**
