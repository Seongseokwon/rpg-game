# 🤖 Claude AI 에이전트 가이드

이 문서는 Claude AI 에이전트가 여신의 샘 프로젝트에서 작업할 때 참고할 수 있는 상세 가이드입니다.

## Claude의 강점

Claude는 다음 작업에 특히 유용합니다:

1. **복잡한 시스템 설계**: 여러 컴포넌트가 연관된 기능
2. **긴 호흡의 개발**: 여러 단계로 나뉘는 작업
3. **코드 리뷰 및 개선**: 기존 코드의 품질 향상
4. **문서 작성**: 상세하고 체계적인 문서

## 프로젝트 구조 심화

### 단일 HTML 아키텍처

여신의 샘은 모든 것을 하나의 `index.html` 파일에 번들링합니다:

```
index.html (최종 결과물)
  ├── <style> 태그: src/game.css
  ├── <script> 태그: src/game.js
  └── <img> 태그들: Base64 인코딩된 art/*.png
```

**빌드 과정:**
1. `src/pack.py` 실행
2. `src/game.css` → `<style>` 태그로 삽입
3. `src/game.js` → `<script>` 태그로 삽입
4. `art/*.png` → Base64 인코딩 후 `<img>` 태그로 삽입
5. `src/shell.html` 템플릿에 위 내용을 조합
6. 최종 `index.html` 생성

### 상태 관리

게임은 `localStorage`를 사용하여 상태를 저장합니다:

```javascript
// 저장
function save() {
  const state = {
    gold: gold,
    star: star,
    team: team,
    ownedSkins: ownedSkins,
    dungeon: currentDungeon,
    // ...
  };
  localStorage.setItem('rpg-save', JSON.stringify(state));
}

// 불러오기
function load() {
  const saved = localStorage.getItem('rpg-save');
  if (saved) {
    const state = JSON.parse(saved);
    gold = state.gold;
    star = state.star;
    // ...
  }
}
```

**주의사항:**
- 새 필드를 추가할 때 `save()` 및 `load()` 함수를 모두 수정해야 합니다
- 기존 세이브 데이터와의 호환성을 고려하세요 (기본값 제공)

### 렌더링 패턴

게임은 명령형 DOM 조작을 사용합니다 (React 등 없음):

```javascript
function renderHeroes() {
  const container = document.getElementById('hero-list');
  container.innerHTML = '';  // 기존 내용 제거
  
  HEROES.forEach(hero => {
    const div = document.createElement('div');
    div.className = 'hero-card';
    div.innerHTML = `
      <img src="${hero.id}Img" />
      <h3>${hero.name}</h3>
      <p>공격: ${hero.baseDmg}</p>
    `;
    div.onclick = () => selectHero(hero);
    container.appendChild(div);
  });
}
```

**주의사항:**
- 성능을 위해 불필요한 재렌더링을 피하세요
- 이벤트 리스너는 `onclick` 등으로 직접 바인딩

## 복잡한 작업 단계별 가이드

### 1. 새로운 시스템 추가 (예: 길드 시스템)

**1단계: 데이터 구조 설계**

`src/game.js`에 데이터 추가:

```javascript
// 길드 데이터
const GUILDS = [
  { id: 1, name: '불의 전사들', level: 1, memberLimit: 10 },
  { id: 2, name: '얼음의 수호자', level: 1, memberLimit: 10 },
  // ...
];

let playerGuild = null;  // 플레이어가 속한 길드
let guildMembers = [];   // 길드원 목록
```

**2단계: UI 추가**

`src/shell.html`:

```html
<div id="guild-tab" class="tab-content" style="display:none">
  <h2>길드</h2>
  <div id="guild-list"></div>
  <div id="guild-detail"></div>
</div>
```

`src/game.css`:

```css
.guild-card {
  background: var(--card-bg);
  border: 2px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin: 8px 0;
}

.guild-card:hover {
  border-color: var(--primary);
  cursor: pointer;
}
```

**3단계: 로직 구현**

`src/game.js`:

```javascript
function renderGuilds() {
  const list = document.getElementById('guild-list');
  list.innerHTML = '';
  
  GUILDS.forEach(guild => {
    const card = document.createElement('div');
    card.className = 'guild-card';
    card.innerHTML = `
      <h3>${guild.name}</h3>
      <p>레벨: ${guild.level}</p>
      <button onclick="joinGuild(${guild.id})">가입</button>
    `;
    list.appendChild(card);
  });
}

function joinGuild(guildId) {
  if (playerGuild) {
    alert('이미 길드에 속해 있습니다!');
    return;
  }
  
  playerGuild = guildId;
  alert(`길드에 가입했습니다!`);
  save();
  renderGuildDetail();
}

function renderGuildDetail() {
  if (!playerGuild) return;
  
  const guild = GUILDS.find(g => g.id === playerGuild);
  const detail = document.getElementById('guild-detail');
  
  detail.innerHTML = `
    <h3>내 길드: ${guild.name}</h3>
    <p>레벨: ${guild.level}</p>
    <button onclick="leaveGuild()">탈퇴</button>
  `;
}
```

**4단계: 저장/불러오기**

`save()` 함수에 추가:

```javascript
function save() {
  const state = {
    // ... 기존 필드들
    playerGuild: playerGuild,
    guildMembers: guildMembers,
  };
  localStorage.setItem('rpg-save', JSON.stringify(state));
}
```

`load()` 함수에 추가:

```javascript
function load() {
  const saved = localStorage.getItem('rpg-save');
  if (saved) {
    const state = JSON.parse(saved);
    // ... 기존 필드들
    playerGuild = state.playerGuild || null;
    guildMembers = state.guildMembers || [];
  }
}
```

**5단계: 탭 연결**

`src/shell.html`에서 탭 버튼 추가:

```html
<nav>
  <button onclick="showTab('home')">홈</button>
  <button onclick="showTab('summon')">소환</button>
  <button onclick="showTab('guild')">길드</button>
  <!-- ... -->
</nav>
```

`src/game.js`의 `showTab()` 함수에 케이스 추가:

```javascript
function showTab(tabName) {
  // ... 기존 탭들 숨기기
  document.getElementById('guild-tab').style.display = 'none';
  
  if (tabName === 'guild') {
    document.getElementById('guild-tab').style.display = 'block';
    renderGuilds();
    renderGuildDetail();
  }
  // ... 다른 탭들
}
```

**6단계: 테스트**

```bash
# 빌드
python3 src/pack.py

# 브라우저에서 테스트
open index.html

# 확인 사항:
# - 길드 탭이 표시되는가?
# - 길드 가입이 작동하는가?
# - 새로고침 후에도 길드 정보가 유지되는가?
# - 탈퇴가 정상 작동하는가?
```

### 2. 성능 최적화

게임은 싱글 스레드 JavaScript로 실행되므로 성능에 주의해야 합니다.

**나쁜 예:**

```javascript
// 매 프레임마다 전체 UI를 재렌더링
setInterval(() => {
  renderAllHeroes();
  renderAllItems();
  renderAllDungeons();
  // ... 모든 것을 다시 그림
}, 100);
```

**좋은 예:**

```javascript
// 변경된 부분만 업데이트
function updateHeroHP(heroId, newHP) {
  const element = document.getElementById(`hero-${heroId}-hp`);
  if (element) {
    element.textContent = newHP;
  }
}

// 필요할 때만 렌더링
function onHeroLevelUp(hero) {
  updateHeroCard(hero);  // 해당 카드만 업데이트
}
```

**전투 루프 최적화:**

```javascript
// 나쁜 예: 매우 빠른 간격으로 실행
let battleInterval = setInterval(updateBattle, 50);

// 좋은 예: 적절한 간격 (사람이 볼 수 있는 속도)
let battleInterval = setInterval(updateBattle, 300);
```

### 3. 에러 처리

사용자 입력이나 데이터 로드 시 에러를 처리하세요:

```javascript
function trainHero(heroId) {
  // 입력 검증
  if (!heroId) {
    console.error('trainHero: heroId가 제공되지 않았습니다');
    return;
  }
  
  const hero = team.find(h => h.id === heroId);
  if (!hero) {
    console.error(`trainHero: 존재하지 않는 영웅 ${heroId}`);
    return;
  }
  
  // 조건 확인
  if (gold < 1000) {
    alert('골드가 부족합니다!');
    return;
  }
  
  // 정상 실행
  gold -= 1000;
  hero.exp += 100;
  
  // 레벨업 체크
  checkLevelUp(hero);
  
  save();
  renderHero(hero);
}
```

### 4. 반응형 UI

게임은 세로 모드를 기본으로 하지만, 다양한 화면 크기를 지원합니다:

```css
/* 모바일 우선 (세로) */
.hero-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 태블릿 (가로) */
@media (min-width: 768px) {
  .hero-list {
    flex-direction: row;
    flex-wrap: wrap;
  }
  
  .hero-card {
    width: calc(50% - 8px);
  }
}

/* 데스크톱 */
@media (min-width: 1024px) {
  .hero-card {
    width: calc(33.333% - 8px);
  }
}
```

### 5. 아트 에셋 추가

새 캐릭터나 UI 요소를 위한 이미지 추가:

**1단계: 이미지 준비**
- PNG 형식 (투명 배경 권장)
- 적절한 크기 (캐릭터는 220px 높이)
- `art/` 폴더에 저장

**2단계: `src/pack.py` 수정**

```python
ART_MAP = {
    # ... 기존 항목들
    "newHero": "new-hero.png",
    "newHeroXmas": "new-hero-xmas.png",
}
```

**3단계: `src/game.js`에서 사용**

```javascript
// HEROES 배열에 추가
{ id:'newHero', name:'새 영웅', role:'딜러', baseDmg:120, baseHp:800, baseCrit:15 },

// 이미지는 자동으로 사용 가능
// pack.py가 <img id="newHeroImg" src="data:image/png;base64,..." /> 를 생성
```

**4단계: 빌드 및 테스트**

```bash
python3 src/pack.py
open index.html
```

## 테스트 작성 가이드

Playwright를 사용한 자동 테스트 작성:

```python
# src/check-new-feature.py
from playwright.sync_api import sync_playwright
import sys

def test_new_feature():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        
        # 게임 로드
        page.goto('file://' + os.path.abspath('index.html'))
        page.wait_for_timeout(1000)
        
        # 길드 탭 클릭
        page.click('text=길드')
        page.wait_for_timeout(500)
        
        # 길드 목록이 표시되는지 확인
        guild_list = page.query_selector('#guild-list')
        assert guild_list is not None, '길드 목록이 없습니다'
        
        # 첫 번째 길드 가입
        page.click('.guild-card:first-child button')
        page.wait_for_timeout(500)
        
        # 가입 확인
        detail = page.query_selector('#guild-detail')
        assert detail is not None, '길드 상세 정보가 없습니다'
        assert '내 길드' in detail.inner_text(), '길드 가입이 되지 않았습니다'
        
        browser.close()
    
    print('✓ 길드 시스템 테스트 통과')

if __name__ == '__main__':
    try:
        test_new_feature()
    except AssertionError as e:
        print(f'✗ 테스트 실패: {e}')
        sys.exit(1)
    except Exception as e:
        print(f'✗ 에러 발생: {e}')
        sys.exit(1)
```

## 디버깅 팁

### 1. 콘솔 로그 활용

```javascript
function trainHero(heroId) {
  console.log('trainHero 호출:', heroId);
  
  const hero = team.find(h => h.id === heroId);
  console.log('찾은 영웅:', hero);
  
  if (!hero) {
    console.error('영웅을 찾을 수 없습니다!');
    return;
  }
  
  // ... 나머지 로직
}
```

### 2. 브레이크포인트

브라우저 개발자 도구 (F12) → Sources 탭:
- `src/game.js` 열기
- 줄 번호 클릭하여 브레이크포인트 설정
- 코드 실행 시 멈추고 변수 확인

### 3. localStorage 확인

브라우저 개발자 도구 → Application 탭 → Local Storage:
- `rpg-save` 키 확인
- 값(JSON)을 복사하여 검증

### 4. 에러 추적

```javascript
try {
  // 위험한 작업
  const result = complexCalculation();
  processResult(result);
} catch (error) {
  console.error('에러 발생:', error);
  console.error('스택 트레이스:', error.stack);
  alert('오류가 발생했습니다. 콘솔을 확인하세요.');
}
```

## 코드 리뷰 체크리스트

PR 제출 전 자가 점검:

### 기능
- [ ] 요구사항을 모두 만족하는가?
- [ ] 엣지 케이스를 고려했는가?
- [ ] 에러 처리가 적절한가?

### 성능
- [ ] 불필요한 렌더링이 없는가?
- [ ] 메모리 누수가 없는가?
- [ ] 큰 데이터를 효율적으로 처리하는가?

### 호환성
- [ ] 기존 세이브 데이터와 호환되는가?
- [ ] 다른 기능에 영향을 주지 않는가?
- [ ] 모바일에서도 작동하는가?

### 코드 품질
- [ ] 변수명이 명확한가?
- [ ] 함수가 단일 책임을 가지는가?
- [ ] 주석이 적절한가?
- [ ] 중복 코드가 없는가?

### 테스트
- [ ] 로컬 빌드 성공
- [ ] 자동 테스트 작성 (새 기능)
- [ ] 수동 테스트 완료
- [ ] 여러 시나리오 확인

## 고급 패턴

### 1. 이벤트 시스템

여러 컴포넌트 간 통신을 위한 이벤트:

```javascript
// 이벤트 리스너 등록
const eventListeners = {};

function on(eventName, callback) {
  if (!eventListeners[eventName]) {
    eventListeners[eventName] = [];
  }
  eventListeners[eventName].push(callback);
}

function emit(eventName, data) {
  if (eventListeners[eventName]) {
    eventListeners[eventName].forEach(callback => {
      callback(data);
    });
  }
}

// 사용 예
on('hero-level-up', (hero) => {
  console.log(`${hero.name}이(가) 레벨업했습니다!`);
  showNotification(`레벨업! ${hero.name}`);
});

emit('hero-level-up', hero);
```

### 2. 상태 머신

복잡한 상태 관리:

```javascript
const BattleState = {
  IDLE: 'idle',
  FIGHTING: 'fighting',
  VICTORY: 'victory',
  DEFEAT: 'defeat'
};

let battleState = BattleState.IDLE;

function startBattle() {
  if (battleState !== BattleState.IDLE) {
    console.error('전투를 시작할 수 없는 상태입니다');
    return;
  }
  
  battleState = BattleState.FIGHTING;
  renderBattle();
}

function endBattle(victory) {
  if (battleState !== BattleState.FIGHTING) {
    console.error('전투 중이 아닙니다');
    return;
  }
  
  battleState = victory ? BattleState.VICTORY : BattleState.DEFEAT;
  renderBattleResult();
  
  // 2초 후 IDLE로 복귀
  setTimeout(() => {
    battleState = BattleState.IDLE;
  }, 2000);
}
```

### 3. 데이터 검증

입력 데이터 검증:

```javascript
function validateHero(hero) {
  const errors = [];
  
  if (!hero.id) errors.push('id가 필요합니다');
  if (!hero.name) errors.push('name이 필요합니다');
  if (typeof hero.baseDmg !== 'number') errors.push('baseDmg는 숫자여야 합니다');
  if (hero.baseDmg < 0) errors.push('baseDmg는 0 이상이어야 합니다');
  
  if (errors.length > 0) {
    throw new Error(`Hero 검증 실패:\n${errors.join('\n')}`);
  }
  
  return true;
}

// HEROES 배열 검증
HEROES.forEach(hero => {
  try {
    validateHero(hero);
  } catch (e) {
    console.error(`잘못된 Hero 데이터: ${hero.id}`, e);
  }
});
```

## 마무리

Claude는 복잡한 작업을 체계적으로 처리하는 데 강점이 있습니다. 다음을 기억하세요:

1. **단계별로 진행**: 큰 작업을 작은 단위로 나누세요
2. **테스트 주도**: 각 단계마다 테스트하세요
3. **문서화**: 복잡한 로직은 주석으로 설명하세요
4. **커뮤니케이션**: 불명확한 부분은 질문하세요

여신의 샘을 더 멋진 게임으로 만들어주세요! 🎮✨
