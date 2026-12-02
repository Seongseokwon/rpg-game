/* Short, non-blocking chapter dialogue. These cues are session-only. */
const MINE_STAGE_STORY = [
  {last:24, lines:['어두운 광산 입구에 박쥐가 모여 있어.', '샘빛을 따라 안쪽으로 가 보자.']},
  {last:28, lines:['고블린들이 광맥을 지키고 있어.', '곡괭이 소리를 따라 길을 찾아보자.']},
  {last:33, lines:['발밑이 울려. 돌 골렘이 깨어났나 봐.', '단단한 몸을 조심해서 지나가자.']},
  {last:36, lines:['깊어질수록 광석의 열기가 강해져.', '동료들과 함께 더 안쪽으로 가자.']},
  {last:39, lines:['커다란 발자국이 왕의 굴로 이어져.', '마지막 길을 뚫고 앞으로 나아가자.']},
  {last:40, lines:['광산 끝에서 바위왕의 기척이 느껴져.', '단단한 외피가 깨질 때까지 힘을 모으자.']},
];
// #224: the forest (1-19) gets the same short lines, once per stretch per session; stage 20 has the king's scene.
const FOREST_STAGE_STORY = [
  {last:2,  lines:['샘터 물이 탁해졌어. 슬라임이 물길을 막고 있나 봐.', '물길을 따라 숲으로 들어가 보자.']},
  {last:5,  lines:['개울을 건너면 숲이 더 깊어져.', '동료들과 함께 앞으로 가자.']},
  {last:10, lines:['늑대 발자국이 많아졌어. 무리가 커지고 있나 봐.', '조금만 더 가면 전직의 길이 열려.']},
  {last:15, lines:['숲이 점점 어두워져.', '샘 쪽에서 커다란 기척이 느껴져.']},
  {last:19, lines:['물길 끝에 거대한 슬라임이 보여.', '왕슬라임이야. 힘을 모아 샘을 되찾자!']},
];
const forestStoryShown = new Set();   // in memory only, like the mine lines
const isStoryStage = stage => stage <= 19 || (stage >= 21 && stage <= 40);
// #194: the opening (first run only, replay from settings, skippable) and the chapter 2 card after the forest king.
const INTRO_CARDS = [
  { art: 'forest-king-sanctuary', text: '여신의 샘이 멈춘 날, 숲의 물이 넘쳐 괴물이 되었다.' },
  { art: 'roro', text: '로로: 「샘까지 길을 뚫을 거야. 쉬는 동안에도 내 몸은 싸워. 축복이 원래 그렇거든.」' },
  { map: ['숲', '광산', '구름성'], text: '물길이 막힌 곳은 세 군데. 먼저 숲부터 되찾자.' },
];
const INTRO_CARD_MS = 2500;
let introIndex = -1, introTimer;
// A save that already played, or one from before this card existed, never gets the opening on its own.
function introDue() {
  return !TEST_MODE && !saveTooNew && !loadFailed && !S.introSeen && S.tutorial === 0 && S.highest.stage === 1 && S.highest.step === 0;
}
function showIntro() {
  introIndex = 0;
  document.getElementById('phone').classList.add('intro-open');
  setHidden(document.getElementById('intro'), false);
  renderIntro();
  document.getElementById('intro-next').focus({ preventScroll: true });
}
function renderIntro() {
  const card = INTRO_CARDS[introIndex];
  document.getElementById('intro-art').innerHTML = card.map
    ? '<ol class="intro-map">' + card.map.map((name, i) => `<li style="--i:${i}">${name}</li>`).join('') + '</ol>'
    : `<img ${artAttrs(card.art)} alt="">`;
  document.getElementById('intro-text').textContent = card.text;
  document.getElementById('intro-dots').textContent = INTRO_CARDS.map((_, i) => i === introIndex ? '●' : '○').join(' ');
  setText(document.getElementById('intro-next'), introIndex === INTRO_CARDS.length - 1 ? '시작하기' : '다음');
  clearTimeout(introTimer);
  introTimer = setTimeout(nextIntro, INTRO_CARD_MS);
}
function nextIntro() {
  if (introIndex < 0) return;
  if (++introIndex < INTRO_CARDS.length) renderIntro(); else endIntro();
}
function endIntro() {
  clearTimeout(introTimer);
  introIndex = -1;
  setHidden(document.getElementById('intro'), true);
  document.getElementById('phone').classList.remove('intro-open');
  if (!S.introSeen) { S.introSeen = true; save(false); }
}
function showChapterStory() {
  const card = document.getElementById('mine-story');
  document.getElementById('mine-story-title').textContent = '챕터 2 · 화덕 마을 광산';
  document.getElementById('mine-story-lines').textContent = '숲의 물길은 뚫었다. 그런데 광산 화덕의 불이 꺼져 간다.\n샘물이 거기까지 닿지 않는다. 로로는 광산으로 향한다.';
  card.classList.remove('clear');
  card.hidden = false;
  clearTimeout(mineStoryTimer);
  mineStoryTimer = setTimeout(clearMineStory, 5000);
}

let mineStoryTimer;
function clearMineStory() {
  clearTimeout(mineStoryTimer);
  const card = document.getElementById('mine-story');
  card.hidden = true;
  card.classList.remove('clear');
}
// #198: after a stage clear the same non-blocking card shows what the clear paid and where the party goes next,
// then hands over to the mine line for that stage (if any). Combat keeps running underneath.
function showClearResult(stage, r) {
  const card = document.getElementById('mine-story');
  const pay = [['골드', r.gold], ['샘빛돌', r.stone], ['별 구슬', r.star]].filter(([, v]) => v > 0).map(([k, v]) => k + ' +' + fmt(v)).join(' · ');
  const next = S.stage !== stage ? '다음: ' + S.stage + '스테이지 · ' + (campaignLocation(S.stage)?.name ?? regionName(S.stage)) : '다음 지역은 준비 중입니다';
  document.getElementById('mine-story-title').textContent = stage + '스테이지 클리어!' + (r.firstClear ? ' · 첫 클리어 보상' : '');
  document.getElementById('mine-story-lines').textContent = pay + '\n' + next;
  card.classList.add('clear');
  card.hidden = false;
  clearTimeout(mineStoryTimer);
  // #194: the forest king's first clear hands over to the chapter 2 card instead of the stage-21 line.
  mineStoryTimer = setTimeout(() => { card.classList.remove('clear'); if (stage === 20 && r.firstClear) showChapterStory(); else showMineStory('stage', S.stage); }, 3500);
}
function showForestStory(stage) {
  const entry = FOREST_STAGE_STORY.find(e => stage <= e.last);
  if (forestStoryShown.has(entry) || document.getElementById('phone').classList.contains('intro-open')) { clearMineStory(); return; }
  forestStoryShown.add(entry);
  const card = document.getElementById('mine-story');
  document.getElementById('mine-story-title').textContent = `숲 ${stage}스테이지`;
  document.getElementById('mine-story-lines').textContent = entry.lines.join('\n');
  card.classList.remove('clear');
  card.hidden = false;
  clearTimeout(mineStoryTimer);
  mineStoryTimer = setTimeout(clearMineStory, 4500);
}
function showMineStory(kind, stage, bossKind) {
  if (!battle.dungeon && kind === 'stage' && stage <= 19) { showForestStory(stage); return; }
  if (battle.dungeon || stage < 21 || stage > 40) { clearMineStory(); return; }
  const card = document.getElementById('mine-story');
  const king = kind === 'boss' && bossKind === 'king';
  const lines = kind === 'stage' ? MINE_STAGE_STORY.find(entry => stage <= entry.last).lines
    : king ? ['바위왕: 내 광맥에는 아무도 지나갈 수 없다!', bossRepeat()
        ? '로로: 단단한 외피부터 깨뜨리자!' : '로로: 외피를 깨고, 방어와 지원 스킬로 장벽을 허물자!']
      : ['광산의 수호자가 길을 막아섰어.', '함께 힘을 모아 돌파하자!'];
  document.getElementById('mine-story-title').textContent = kind === 'stage' ? `광산 ${stage}스테이지` : king ? '바위왕 등장' : '광산의 수호자';
  document.getElementById('mine-story-lines').textContent = lines.join('\n');
  card.classList.remove('clear');
  card.hidden = false;
  clearTimeout(mineStoryTimer);
  mineStoryTimer = setTimeout(clearMineStory, 4500);
}
