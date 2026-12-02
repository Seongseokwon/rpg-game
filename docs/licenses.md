# 리소스 출처와 라이선스

기준 저장소 상태는 v0.1.45입니다. 이 목록의 이력은 파일이 저장소에 들어오거나 변경된 사실을 보여 줍니다. 프로젝트 소유자는 기존 아트가 모두 AI로 생성되었다고 확인했습니다. 개별 파일에 사용한 서비스, 참조 이미지와 이용 허락은 저장소 이력만으로 확인되지 않아 별도로 표시했습니다.

## 확인된 조건과 기록

- Jua는 The Jua Project Authors의 SIL Open Font License 1.1입니다. 원문은 [OFL-Jua.txt](../art/fonts/OFL-Jua.txt)이며 배포 빌드의 `/licenses.html`에도 저작권과 라이선스 전문을 제공합니다. 배포 빌드는 원본(`Jua-Regular.woff2`)을 `scripts/subset-font.py`로 나눈 서브셋 두 개(`Jua-core.woff2`, `Jua-rest.woff2`, 힌팅 제거)를 씁니다. OFL 1.1은 수정본 배포를 허용하며, 원본 고지에 예약 글꼴 이름(Reserved Font Name)이 없어 이름을 그대로 씁니다. 수정본도 같은 라이선스로 배포합니다(#204).
- `@supabase/supabase-js` 2.49.8과 저장소의 벤더 파일에는 Supabase의 MIT 고지가 있습니다. 원문은 [SUPABASE-LICENSE.txt](../src/vendor/SUPABASE-LICENSE.txt)이며 `/licenses.html`에도 제공합니다. 다른 npm 의존성은 각 패키지의 고지와 잠금 파일을 확인합니다.
- 확인 당시 `@supabase/storage-js` 2.7.1은 패키지 메타데이터에 MIT를 표시하지만 동봉한 `LICENSE`는 Apache 2.0입니다. 실제 배포에 포함되는 의존성과 이 불일치는 배포 전에 별도 확인이 필요합니다.
- `src/sfx.js`의 효과음은 Web Audio API로 합성합니다. 저장소에 배포용 음원 파일은 확인되지 않았습니다. `Sfx.useFile`로 외부 음원을 추가할 경우 해당 파일의 출처와 허락을 별도로 기록해야 합니다.
- 소유자가 기존 아트를 AI로 생성했다고 확인했지만, 개별 이미지에 사용된 서비스와 제3자 라이선스는 확인되지 않았습니다. 출시 또는 재배포 전에 제작 원본, 참조 이미지, 제작 도구의 이용 조건과 제3자 권리를 소유자가 확인해야 합니다. 개별 이미지의 출처가 확인되면 아래 행을 갱신합니다.

## 표의 분류

| 코드 | 확인된 내용 |
| --- | --- |
| A | 이 작업 대화에서 OpenAI 이미지 생성 도구를 사용해 제작한 그림입니다. 참조한 기존 게임 그림의 권리 상태는 별도로 확인해야 합니다. |
| P | 이 작업 대화에서 Python Pillow로 도형을 그려 제작한 등급 테마와 해당 색상 데이터입니다. 프로젝트 코드에 따라 생성됐으며 별도의 제3자 이미지 라이선스는 확인되지 않았습니다. |
| U | 소유자에 따르면 기존 아트는 AI로 생성됐습니다. 개별 파일의 서비스·참조 이미지·이용 허락은 확인되지 않았습니다. |
| F | Jua 글꼴 또는 동봉된 SIL OFL 1.1 전문입니다. |

아래 이력은 해당 경로의 마지막 변경 커밋입니다. PNG에서 WebP로 변환된 파일이나 기존 그림을 수정한 파일은 해당 커밋이 최초 제작을 뜻하지 않습니다. `art/raw-new/`는 저장소에 보관된 원본 후보이며 개별 생성 서비스와 참조 자료는 확인이 필요합니다.

## 파일별 목록

| 파일 | 분류 | 마지막 변경 |
| --- | --- | --- |
| `art/app/apple-touch-icon.png` | U | `d758538` |
| `art/app/favicon-16.png` | U | `d758538` |
| `art/app/favicon-32.png` | U | `d758538` |
| `art/app/icon-192.png` | U | `d758538` |
| `art/app/icon-512.png` | U | `d758538` |
| `art/app/icon-maskable-512.png` | U | `d758538` |
| `art/avatar-roro.webp` | U | `3d5a904` |
| `art/bg-forest.webp` | U | `3d5a904` |
| `art/bg-mine.webp` | U | `3d5a904` |
| `art/bg-sky.webp` | U | `3d5a904` |
| `art/bg/bg-forest-bridge.webp` | U | `3d5a904` |
| `art/bg/bg-forest-clearing.webp` | U | `3d5a904` |
| `art/bg/bg-forest-deep.webp` | U | `3d5a904` |
| `art/bg/bg-forest-gate.webp` | U | `3d5a904` |
| `art/bg/bg-forest-king-ground.webp` | A | `5354a0e` |
| `art/bg/bg-forest-king-sanctuary.webp` | A | `5354a0e` |
| `art/bg/bg-forest-mushrooms.webp` | U | `3d5a904` |
| `art/bg/bg-forest-roots.webp` | U | `3d5a904` |
| `art/bg/bg-forest-stones.webp` | U | `3d5a904` |
| `art/bg/bg-login-spring.webp` | A | 2026-12-01, OpenAI 이미지 생성 도구로 텍스트 프롬프트에서 제작 |
| `art/bg/bg-mine-forge.webp` | A | 2026-12-02, OpenAI 이미지 생성 도구로 제작. 구도 참고는 `art/bg-mine.webp` |
| `art/bg/bg-mine-king-arena.webp` | A | 2026-12-02, OpenAI 이미지 생성 도구로 제작. 구도 참고는 `art/bg-mine.webp` |
| `art/bg/bg-mine-lair.webp` | A | 2026-12-02, OpenAI 이미지 생성 도구로 제작. 구도 참고는 `art/bg-mine.webp` |
| `art/bg/bg-mine-vein.webp` | A | 2026-12-02, OpenAI 이미지 생성 도구로 제작. 구도 참고는 `art/bg-mine.webp` |
| `art/bingha.webp` | U | `3d5a904` |
| `art/boss/forest-boss-mushroom.webp` | U | `3d5a904` |
| `art/boss/forest-boss-slime.webp` | U | `3d5a904` |
| `art/boss/forest-boss-stump.webp` | U | `3d5a904` |
| `art/boss/forest-boss-thorn.webp` | U | `3d5a904` |
| `art/boss/forest-boss-wolf.webp` | U | `3d5a904` |
| `art/boss/mine-boss-golem.png` | A | `505832e` |
| `art/boss/mine-king.png` | A | `505832e` |
| `art/bulssi.webp` | U | `3d5a904` |
| `art/byeorak.webp` | U | `3d5a904` |
| `art/chani.webp` | U | `3d5a904` |
| `art/cur-exp.webp` | U | `3d5a904` |
| `art/cur-gold.webp` | U | `3d5a904` |
| `art/cur-star.webp` | U | `3d5a904` |
| `art/cur-stone.webp` | U | `3d5a904` |
| `art/daily-dungeon.webp` | U | `3d5a904` |
| `art/danbi.webp` | U | `3d5a904` |
| `art/eunbit.webp` | U | `3d5a904` |
| `art/fonts/Jua-Regular.woff2` | F | `fb2ff8d` |
| `art/fonts/OFL-Jua.txt` | F | `fb2ff8d` |
| `art/fonts/Jua-core.woff2`, `art/fonts/Jua-rest.woff2`, `art/fonts/jua.css` | F | #204 (원본 서브셋) |
| `art/gear-armor.webp` | A | `d1dc3fd` |
| `art/gear-boots.webp` | A | `d1dc3fd` |
| `art/gear-cape.webp` | A | `d1dc3fd` |
| `art/gear-gloves.webp` | A | `d1dc3fd` |
| `art/gear-helm.webp` | A | `d1dc3fd` |
| `art/gear-weapon.webp` | U | `3d5a904` |
| `art/gear/weapon-g1-q1.webp` | U | `3d5a904` |
| `art/gear/weapon-g1-q2.webp` | U | `3d5a904` |
| `art/gear/weapon-g1-q3.webp` | U | `3d5a904` |
| `art/gear/weapon-g1-q4.webp` | U | `3d5a904` |
| `art/gear/weapon-g2-q1.webp` | U | `3d5a904` |
| `art/gear/weapon-g2-q2.webp` | U | `3d5a904` |
| `art/gear/weapon-g2-q3.webp` | U | `3d5a904` |
| `art/gear/weapon-g2-q4.webp` | U | `3d5a904` |
| `art/gear/weapon-g3-q1.webp` | U | `3d5a904` |
| `art/gear/weapon-g3-q2.webp` | U | `3d5a904` |
| `art/gear/weapon-g3-q3.webp` | U | `3d5a904` |
| `art/gear/weapon-g3-q4.webp` | U | `3d5a904` |
| `art/gear/weapon-g4-q1.webp` | U | `3d5a904` |
| `art/gear/weapon-g4-q2.webp` | U | `3d5a904` |
| `art/gear/weapon-g4-q3.webp` | U | `3d5a904` |
| `art/gear/weapon-g4-q4.webp` | U | `3d5a904` |
| `art/grade/g1/badge.png` | P | `1fd6501` |
| `art/grade/g1/card-bg.png` | P | `1fd6501` |
| `art/grade/g1/frame-card.png` | P | `1fd6501` |
| `art/grade/g1/frame-slot.png` | P | `1fd6501` |
| `art/grade/g1/pillar_8f.png` | P | `1fd6501` |
| `art/grade/g1/token.json` | P | `1fd6501` |
| `art/grade/g2/badge.png` | P | `1fd6501` |
| `art/grade/g2/card-bg.png` | P | `1fd6501` |
| `art/grade/g2/frame-card.png` | P | `1fd6501` |
| `art/grade/g2/frame-slot.png` | P | `1fd6501` |
| `art/grade/g2/pillar_8f.png` | P | `1fd6501` |
| `art/grade/g2/token.json` | P | `1fd6501` |
| `art/grade/g3/badge.png` | P | `1fd6501` |
| `art/grade/g3/card-bg.png` | P | `1fd6501` |
| `art/grade/g3/frame-card.png` | P | `1fd6501` |
| `art/grade/g3/frame-slot.png` | P | `1fd6501` |
| `art/grade/g3/pillar_8f.png` | P | `1fd6501` |
| `art/grade/g3/token.json` | P | `1fd6501` |
| `art/grade/g4/badge.png` | P | `1fd6501` |
| `art/grade/g4/card-bg.png` | P | `1fd6501` |
| `art/grade/g4/frame-card.png` | P | `1fd6501` |
| `art/grade/g4/frame-slot.png` | P | `1fd6501` |
| `art/grade/g4/pillar_8f.png` | P | `1fd6501` |
| `art/grade/g4/sparkle_6f.png` | P | `1fd6501` |
| `art/grade/g4/token.json` | P | `1fd6501` |
| `art/gureum.webp` | U | `3d5a904` |
| `art/haneul-xmas.webp` | U | `3d5a904` |
| `art/haneul.webp` | U | `3d5a904` |
| `art/haram.webp` | U | `3d5a904` |
| `art/hari.webp` | U | `3d5a904` |
| `art/hud-mail.webp` | U | `3d5a904` |
| `art/hud-rank.webp` | U | `3d5a904` |
| `art/hud-settings.webp` | U | `3d5a904` |
| `art/hwasan.webp` | U | `3d5a904` |
| `art/icon-lock.webp` | U | `3d5a904` |
| `art/icon/el-fire.webp` | U | `3d5a904` |
| `art/icon/el-ice.webp` | U | `3d5a904` |
| `art/icon/el-light.webp` | U | `3d5a904` |
| `art/icon/el-thunder.webp` | U | `3d5a904` |
| `art/icon/hud-boss-challenge.webp` | U | `3d5a904` |
| `art/icon/role-atk.webp` | U | `3d5a904` |
| `art/icon/role-def.webp` | U | `3d5a904` |
| `art/icon/role-sup.webp` | U | `3d5a904` |
| `art/icon/star-empty.webp` | U | `3d5a904` |
| `art/icon/star-red.webp` | U | `3d5a904` |
| `art/icon/star-yellow.webp` | U | `3d5a904` |
| `art/icon/stat-aspd.webp` | U | `3d5a904` |
| `art/icon/stat-atk.webp` | U | `3d5a904` |
| `art/icon/stat-cdmg.webp` | U | `3d5a904` |
| `art/icon/stat-crit.webp` | U | `3d5a904` |
| `art/icon/stat-def.webp` | U | `3d5a904` |
| `art/icon/stat-hp.webp` | U | `3d5a904` |
| `art/icon/stat-power.webp` | U | `3d5a904` |
| `art/icon/stat-skill.webp` | U | `3d5a904` |
| `art/illust/illust-haneul-xmas.webp` | U | `fb2ff8d` |
| `art/illust/illust-noel-xmas.webp` | U | `fb2ff8d` |
| `art/illust/illust-nunhwa-xmas.webp` | U | `fb2ff8d` |
| `art/illust/illust-saebyeol-xmas.webp` | U | `fb2ff8d` |
| `art/iseul.webp` | U | `3d5a904` |
| `art/item/chest-idle-0.webp` | U | `3d5a904` |
| `art/item/chest-idle-1.webp` | U | `3d5a904` |
| `art/item/chest-idle-2.webp` | U | `3d5a904` |
| `art/item/chest-idle-3.webp` | U | `3d5a904` |
| `art/item/chest-idle-4.webp` | U | `3d5a904` |
| `art/item/chest-mission-1.webp` | U | `3d5a904` |
| `art/item/chest-mission-2.webp` | U | `3d5a904` |
| `art/item/chest-mission-3.webp` | U | `3d5a904` |
| `art/item/chest-month-1.webp` | U | `3d5a904` |
| `art/item/chest-month-2.webp` | U | `3d5a904` |
| `art/item/chest-month-3.webp` | U | `3d5a904` |
| `art/item/chest-month-4.webp` | U | `3d5a904` |
| `art/item/shard-g1.webp` | U | `3d5a904` |
| `art/item/shard-g2.webp` | U | `3d5a904` |
| `art/item/shard-g3.webp` | U | `3d5a904` |
| `art/item/shard-g4.webp` | U | `3d5a904` |
| `art/item/ticket-gold.webp` | U | `3d5a904` |
| `art/item/ticket-shard.webp` | U | `3d5a904` |
| `art/item/ticket-stone.webp` | U | `3d5a904` |
| `art/kingslime.webp` | U | `3d5a904` |
| `art/miri.webp` | U | `3d5a904` |
| `art/mob/forest-acorn-imp.webp` | U | `3d5a904` |
| `art/mob/forest-creek-beetle.webp` | U | `3d5a904` |
| `art/mob/forest-leaf-spirit.webp` | U | `3d5a904` |
| `art/mob/forest-mushroom-elite.webp` | U | `3d5a904` |
| `art/mob/forest-slime-elite.webp` | U | `3d5a904` |
| `art/mob/forest-wolf-elite.webp` | U | `3d5a904` |
| `art/mob/mine-bat.png` | A | `505832e` |
| `art/mob/mine-goblin-elite.png` | A | `505832e` |
| `art/mob/mine-goblin.png` | A | `505832e` |
| `art/mob/mine-golem-elite.png` | A | `505832e` |
| `art/mob/mine-golem.png` | A | `505832e` |
| `art/mushroom.webp` | U | `3d5a904` |
| `art/nav-battle.webp` | U | `3d5a904` |
| `art/nav-enhance.webp` | U | `3d5a904` |
| `art/nav-party.webp` | U | `3d5a904` |
| `art/nav-shop.webp` | U | `3d5a904` |
| `art/nav-skill.webp` | U | `3d5a904` |
| `art/nav-train.webp` | U | `3d5a904` |
| `art/noel-xmas.webp` | U | `3d5a904` |
| `art/noel.webp` | U | `3d5a904` |
| `art/nunhwa-xmas.webp` | U | `3d5a904` |
| `art/nunhwa.webp` | U | `3d5a904` |
| `art/raw-new/bingha.jpg` | U | `fb2ff8d` |
| `art/raw-new/bulssi.jpg` | U | `fb2ff8d` |
| `art/raw-new/byeorak.jpg` | U | `fb2ff8d` |
| `art/raw-new/chani.jpg` | U | `fb2ff8d` |
| `art/raw-new/danbi.jpg` | U | `fb2ff8d` |
| `art/raw-new/eunbit.jpg` | U | `fb2ff8d` |
| `art/raw-new/gureum.jpg` | U | `fb2ff8d` |
| `art/raw-new/haram.jpg` | U | `fb2ff8d` |
| `art/raw-new/hari.jpg` | U | `fb2ff8d` |
| `art/raw-new/hwasan.jpg` | U | `fb2ff8d` |
| `art/raw-new/iseul.jpg` | U | `fb2ff8d` |
| `art/raw-new/noel.jpg` | U | `fb2ff8d` |
| `art/raw-new/nunhwa.jpg` | U | `fb2ff8d` |
| `art/raw-new/saebyeol.jpg` | U | `fb2ff8d` |
| `art/raw-new/seori.jpg` | U | `fb2ff8d` |
| `art/raw-new/sujeong.jpg` | U | `fb2ff8d` |
| `art/raw-new/toto.jpg` | U | `fb2ff8d` |
| `art/roro.webp` | U | `3d5a904` |
| `art/saebyeol-xmas.webp` | U | `3d5a904` |
| `art/saebyeol.webp` | U | `3d5a904` |
| `art/seori.webp` | U | `3d5a904` |
| `art/shop-plus.webp` | U | `3d5a904` |
| `art/shop-protect.webp` | U | `3d5a904` |
| `art/shop-restore.webp` | U | `3d5a904` |
| `art/shop-safeline.webp` | U | `3d5a904` |
| `art/slime.webp` | U | `3d5a904` |
| `art/splash-well.webp` | U | `3d5a904` |
| `art/sujeong.webp` | U | `3d5a904` |
| `art/summon-bg-portrait.webp` | U | `3d5a904` |
| `art/summon-bg-wide.webp` | U | `3d5a904` |
| `art/tani.webp` | U | `3d5a904` |
| `art/toto.webp` | U | `3d5a904` |
| `art/wolf.webp` | U | `3d5a904` |

## 관리

- 새 에셋을 추가하거나 교체할 때 파일별 제작자, 도구와 버전, 생성·구매일, 참조 자료, 이용 허락 및 증빙 위치를 기록합니다.
- A 및 P 분류의 도구 사용은 이번 작업 대화에서 확인한 내용입니다. 도구별 약관과 입력 자료의 권리는 별도 확인 대상입니다.
- 개인정보 처리 현황은 [개인정보 처리방침](../public/privacy.html)에서 안내합니다.
