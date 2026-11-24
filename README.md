# 여신의 샘

세로 모드 방치형 RPG 게임. Vite로 빌드하고 이미지·스크립트는 별도 파일로 제공됩니다. 기존 단일 HTML 빌드는 회귀 검사와 오프라인 확인용으로 유지합니다.

## Vite 개발 및 배포

Node.js 20.19 이상 또는 22.12 이상을 사용합니다. `npm ci`로 의존성을 설치한 뒤, `.env.example`을 `.env`로 복사하고 Supabase 프로젝트 URL과 공개 키를 설정합니다. 서비스 역할 키는 넣지 마세요.

```bash
npm ci
cp .env.example .env
npm run dev
npm run build
npm run preview
```

Vercel에는 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`를 Production과 Preview 환경에 설정합니다. `vercel.json`이 `npm run build`를 실행하며 결과는 `dist/`에 생성됩니다. Preview URL에서 OAuth와 저장을 시험하려면 Supabase의 허용 리디렉션 URL과 Edge Function의 Origin 허용 설정이 필요합니다. Google OAuth 실기기 검증, 기존 기기 강제 로그아웃과 서버 측 게임 상태 검증은 아직 미완료입니다.

`python3 src/pack.py`는 기존 자동 검사 및 단일 HTML을 위한 별도 경로이며 Vercel 빌드에는 사용하지 않습니다.

## 폴더 구조

```
rpg-game/
├── src/
│   ├── game.js       # 게임 로직
│   ├── game.css      # 스타일
│   ├── shell.html    # HTML 템플릿
│   ├── pack.py       # 빌드 스크립트
│   └── check-*.py    # 자동 테스트 (8개)
├── art/              # 게임 아트 (스프라이트, 배경, UI)
│   └── illust/       # 프로모션 일러스트
├── index.html        # 빌드 결과 (실행 파일)
└── README.md
```

## 시작하기

### 1. Python 3 설치

**Windows**:
- [python.org](https://www.python.org/downloads/)에서 설치 프로그램 다운로드 및 실행
- 설치 시 "Add Python to PATH" 체크

**macOS**:
```bash
# Homebrew로 설치 (권장)
brew install python3

# 또는 python.org에서 설치 프로그램 다운로드
```

**Linux**: 대부분의 배포판에 기본 포함 (`python3`)

### 2. 저장소 클론 및 브랜치 전환

```bash
# 클론
git clone https://github.com/Seongseokwon/rpg-game.git
cd rpg-game

# 작업 브랜치로 전환 (예시)
git checkout cursor/summon-showcase-redesign-b6cb
```

### 3. 빌드

**Windows (PowerShell)**:
```powershell
python src/pack.py
```

**macOS / Linux (Terminal)**:
```bash
python3 src/pack.py
```

빌드 스크립트는 `src/game.js`, `src/game.css`, `src/shell.html`과 `art/` 폴더의 모든 아트 애셋을 하나의 `index.html` 파일로 번들링합니다. encoding='utf-8' 처리로 한국어 Windows(기본 cp949)에서도 정상 작동합니다.

### 4. 게임 플레이

Chrome 브라우저에서 `index.html`을 열어서 플레이하세요.

**Windows (PowerShell)**:
```powershell
start index.html
```

**macOS (Terminal)**:
```bash
open index.html
```

**Linux (Terminal)**:
```bash
xdg-open index.html
```

## 테스트 실행

### Playwright 설치 (최초 1회)

**Windows (PowerShell)**:
```powershell
pip install playwright
playwright install chromium
```

**macOS / Linux (Terminal)**:
```bash
pip3 install playwright
playwright install chromium
```

### 모든 테스트 실행

**Windows (PowerShell)**:
```powershell
python src/check-dungeon.py
python src/check-fixes.py
python src/check-gacha.py
python src/check-idle.py
python src/check-missions.py
python src/check-relayout.py
python src/check-summon.py
python src/check-train.py
```

**macOS / Linux (Terminal)**:
```bash
python3 src/check-dungeon.py
python3 src/check-fixes.py
python3 src/check-gacha.py
python3 src/check-idle.py
python3 src/check-missions.py
python3 src/check-relayout.py
python3 src/check-summon.py
python3 src/check-train.py
```

**테스트 범위**: 8개 테스트가 전투, 소환, 던전, 훈련, 미션, 오프라인 보상, 반응형 레이아웃, UI 버그 수정 등을 검증합니다.

## 새 동료/스킨 아트 추가 방법

### 1. 아트 파일 준비

PNG 파일을 `art/` 폴더에 추가합니다.
- 동료 스프라이트: 투명 배경, 220px 높이 (하늘은 240px)
- 스킨 스프라이트: 기본 동료와 동일한 규격

### 2. `src/pack.py` 수정

`ART_MAP`에 키와 파일명을 추가:

```python
ART_MAP = {
    # ... 기존 항목 ...
    "newHero": "new-hero.png",
    "newHeroXmas": "new-hero-xmas.png",
}
```

### 3. `src/game.js` 수정

**동료 추가**: `HEROES` 배열에 추가 (line ~39)

```javascript
{ id:'newHero', name:'새 영웅', role:'딜러', baseDmg:120, baseHp:800, baseCrit:15 },
```

**스킨 추가**: `SKINS` 배열에 추가 (line ~74)

```javascript
// 틴트/액세서리 스킨 (기본 스프라이트 재사용)
{ id:'newHero-rare', hero:'newHero', tier:'희귀', name:'레어 스킨', atk:1, hp:0, crit:0, star:500, gold:25000, tint:'#ff0000', acc:null, image:null },

// 이미지 스킨 (별도 스프라이트)
{ id:'newHero-xmas', hero:'newHero', tier:'크리스마스', name:'크리스마스 스킨', atk:2, hp:0, crit:0, star:5000, gold:250000, tint:null, acc:null, image:'newHeroXmas' },
```

**스프라이트 좌우 반전**: 필요시 `SPRITE_FLIP` 객체에 추가 (line ~196)

```javascript
const SPRITE_FLIP = {
  roro: true,
  newHero: false,  // 오른쪽을 보면 false, 왼쪽을 보면 true
};
```

### 4. 빌드 및 테스트

```bash
python3 src/pack.py
# 브라우저에서 index.html 열어서 확인
```

## 이슈 작성

버그, 기능 개선, 새 기능, 기획과 밸런스, 아트와 UI는 GitHub 이슈 양식으로 작성하면 됩니다. 작성 방법과 Codex, Claude 호출 방법은 [이슈 작성 가이드](.github/ISSUE_GUIDE.md)를 참고하세요.

---

**라이선스**: 게임 로직과 아트는 프로젝트 소유자의 자산입니다. 폰트(Jua)는 OFL 라이선스를 따릅니다.
