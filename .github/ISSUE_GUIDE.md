# 🤖 AI 에이전트 작성 가이드

이 문서는 GitHub 이슈를 작성한 후 AI 에이전트(Codex 또는 Claude)에게 작업을 위임하는 방법을 설명합니다.

## 개요

여신의 샘 프로젝트는 두 가지 AI 에이전트를 활용할 수 있습니다:

1. **Codex**: GitHub 이슈 댓글에서 `@codex`로 호출
2. **Claude**: Claude GitHub App과 워크플로를 통해 호출

## 1. Codex 사용법

### 설정

Codex는 별도 설정 없이 GitHub 이슈 댓글에서 바로 호출할 수 있습니다.

### 호출 방법

이슈를 작성한 후, 댓글에 다음과 같이 작성하세요:

```
@codex 이 버그를 수정해주세요
```

### 예시

**버그 수정 요청:**
```
@codex

훈련소에서 훈련 버튼을 누르면 게임이 멈추는 버그를 수정해주세요.
src/game.js의 trainHero 함수를 확인해보세요.
```

**기능 구현 요청:**
```
@codex

길드 시스템을 구현해주세요.
- 길드 생성 및 가입 UI
- 길드 데이터 저장 (localStorage 사용)
- 길드 멤버 목록 표시
```

**밸런스 조정 요청:**
```
@codex

하늘 캐릭터의 능력치를 다음과 같이 조정해주세요:
- baseDmg: 100 → 150
- baseCrit: 10 → 20
src/game.js의 HEROES 배열을 수정하세요.
```

## 2. Claude 사용법

### 설정

Claude를 사용하려면 다음 설정이 필요합니다:

1. **Claude GitHub App 설치**
   - GitHub 저장소 설정 → Apps → Claude GitHub App 설치
   - 저장소에 대한 읽기/쓰기 권한 부여

2. **워크플로 파일 생성**

   `.github/workflows/claude.yml` 파일을 생성하고 다음 내용을 추가하세요:

   ```yaml
   name: Claude AI Agent
   
   on:
     issue_comment:
       types: [created]
   
   jobs:
     claude:
       if: contains(github.event.comment.body, '@claude')
       runs-on: ubuntu-latest
       
       steps:
         - name: Checkout
           uses: actions/checkout@v4
         
         - name: Claude AI
           uses: anthropics/claude-action@v1
           with:
             github-token: ${{ secrets.GITHUB_TOKEN }}
             anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
   ```

3. **API 키 설정**
   - GitHub 저장소 설정 → Secrets and variables → Actions
   - `ANTHROPIC_API_KEY` 추가 (Claude API 키)

### 호출 방법

Codex와 동일하게 이슈 댓글에 `@claude`로 호출합니다:

```
@claude 이 기능을 구현해주세요
```

### 예시

**복잡한 기능 구현:**
```
@claude

펫 시스템을 구현해주세요:

1. 펫 데이터 구조:
   - id, name, type, bonusAtk, bonusHp
   - 5종류: 불새, 얼음용, 나무정령, 돌거북, 번개호랑이

2. UI 추가:
   - 새 탭 "펫" 추가
   - 펫 목록 표시
   - 펫 활성화/비활성화 버튼

3. 보너스 적용:
   - 활성화된 펫의 능력치를 플레이어에게 추가
   - 전투 시스템에 반영

src/game.js를 수정하고, 테스트 코드도 작성해주세요.
```

**아트 작업 요청:**
```
@claude

새 캐릭터 "불사조" 스프라이트 작업:

1. art/ 폴더에 phoenix.png 추가 (220px 높이, 투명 배경)
2. src/pack.py의 ART_MAP에 "phoenix" 추가
3. src/game.js의 HEROES에 불사조 데이터 추가:
   - role: 딜러
   - baseDmg: 180
   - baseHp: 700
   - baseCrit: 25

빌드 후 테스트까지 진행해주세요.
```

## 3. Codex vs Claude 선택 가이드

### Codex를 사용하면 좋은 경우:
- 빠른 버그 수정
- 간단한 기능 추가
- 밸런스 수치 조정
- 코드 리팩토링

### Claude를 사용하면 좋은 경우:
- 복잡한 새 기능 개발
- 아키텍처 변경
- 여러 파일을 수정하는 작업
- 테스트 코드 작성

### 둘 다 사용하기:
특정 작업에서 두 에이전트를 함께 활용할 수도 있습니다:

```
@codex 먼저 버그를 수정해주세요.
```

이후 댓글에서:

```
@claude 수정된 코드에 대한 테스트 코드를 작성해주세요.
```

## 4. 모범 사례

### ✅ 좋은 요청:

**명확하고 구체적:**
```
@codex

src/game.js의 calculateDamage 함수에서 치명타 계산이 잘못되었습니다.
현재는 항상 2배인데, 캐릭터의 baseCrit 값을 확률로 사용해야 합니다.
예: baseCrit이 20이면 20% 확률로 치명타 발생.
```

**단계별 작업 명시:**
```
@claude

던전 시스템 추가:

1단계: 데이터 구조
- DUNGEONS 배열 추가 (5개 던전, 각 10층)
- 각 층마다 몬스터, 보상 정의

2단계: UI
- "던전" 탭 추가
- 던전 목록 및 현재 층 표시
- "입장" 버튼

3단계: 로직
- 던전 전투 시스템
- 클리어 보상 지급
- 진행도 저장

한 단계씩 완료 후 다음 단계로 진행해주세요.
```

### ❌ 나쁜 요청:

**너무 모호함:**
```
@codex 게임을 더 재미있게 만들어주세요
```

**정보 부족:**
```
@codex 버그 수정해주세요
```
(어떤 버그인지, 어디서 발생하는지 불명확)

**범위가 너무 광범위:**
```
@claude 게임 전체를 다시 만들어주세요
```

## 5. 작업 확인 및 리뷰

에이전트가 작업을 완료하면:

1. **PR(Pull Request) 생성**: 에이전트가 자동으로 PR을 만듭니다
2. **변경사항 확인**: PR에서 코드 변경 내용을 리뷰합니다
3. **로컬 테스트**:
   ```bash
   git checkout <branch-name>
   python3 src/pack.py
   # index.html을 브라우저에서 테스트
   ```
4. **피드백**: 수정이 필요하면 PR 댓글에 추가 요청을 작성합니다
5. **병합**: 모든 것이 정상이면 PR을 병합합니다

## 6. 주의사항

- **저장소 권한**: GitHub 담당자(assignees)는 저장소 쓰기 권한이 있는 사용자만 지정할 수 있습니다. 이슈 양식의 "담당 AI 에이전트" 드롭다운은 선택사항이며, 실제 호출은 댓글에서 `@codex` 또는 `@claude`로 합니다.

- **API 한도**: Claude는 API 사용량 제한이 있을 수 있습니다. 무료 티어의 경우 하루 사용량을 확인하세요.

- **복잡한 작업**: 한 번에 너무 많은 작업을 요청하면 에이전트가 혼란스러울 수 있습니다. 작은 단위로 나누어 요청하세요.

- **코드 리뷰**: AI가 생성한 코드는 항상 리뷰가 필요합니다. 버그나 보안 이슈가 있을 수 있습니다.

## 7. 문제 해결

### 에이전트가 응답하지 않을 때:
- 댓글이 정확히 `@codex` 또는 `@claude`를 포함하는지 확인
- Claude의 경우 워크플로 파일과 API 키가 올바르게 설정되었는지 확인
- GitHub Actions 로그 확인 (저장소 → Actions 탭)

### 에이전트가 잘못된 작업을 했을 때:
- PR 댓글에 구체적인 피드백 작성
- 필요 시 PR을 닫고 새 이슈로 다시 요청

---

**더 많은 정보:**
- [AGENTS.md](../AGENTS.md) - 에이전트 작업 규칙 및 지침
- [CLAUDE.md](../CLAUDE.md) - Claude 전용 가이드
