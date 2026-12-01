/* Short, non-blocking chapter dialogue. These cues are session-only. */
const MINE_STAGE_STORY = [
  {last:24, lines:['어두운 광산 입구에 박쥐가 모여 있어.', '샘빛을 따라 안쪽으로 가 보자.']},
  {last:28, lines:['고블린들이 광맥을 지키고 있어.', '곡괭이 소리를 따라 길을 찾아보자.']},
  {last:33, lines:['발밑이 울려. 돌 골렘이 깨어났나 봐.', '단단한 몸을 조심해서 지나가자.']},
  {last:36, lines:['깊어질수록 광석의 열기가 강해져.', '동료들과 함께 더 안쪽으로 가자.']},
  {last:39, lines:['커다란 발자국이 왕의 굴로 이어져.', '마지막 길을 뚫고 앞으로 나아가자.']},
  {last:40, lines:['광산 끝에서 바위왕의 기척이 느껴져.', '단단한 외피가 깨질 때까지 힘을 모으자.']},
];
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
  const next = S.stage !== stage ? '다음: ' + S.stage + '스테이지 · ' + (forestLocation(S.stage)?.name ?? regionName(S.stage)) : '다음 지역은 준비 중입니다';
  document.getElementById('mine-story-title').textContent = stage + '스테이지 클리어!' + (r.firstClear ? ' · 첫 클리어 보상' : '');
  document.getElementById('mine-story-lines').textContent = pay + '\n' + next;
  card.classList.add('clear');
  card.hidden = false;
  clearTimeout(mineStoryTimer);
  mineStoryTimer = setTimeout(() => { card.classList.remove('clear'); showMineStory('stage', S.stage); }, 3500);
}
function showMineStory(kind, stage, bossKind) {
  if (battle.dungeon || stage < 21 || stage > 40) { clearMineStory(); return; }
  const card = document.getElementById('mine-story');
  const king = kind === 'boss' && bossKind === 'king';
  const lines = kind === 'stage' ? MINE_STAGE_STORY.find(entry => stage <= entry.last).lines
    : king ? ['바위왕: 내 광맥에는 아무도 지나갈 수 없다!', '로로: 단단한 외피부터 깨뜨리자!']
      : ['광산의 수호자가 길을 막아섰어.', '함께 힘을 모아 돌파하자!'];
  document.getElementById('mine-story-title').textContent = kind === 'stage' ? `광산 ${stage}스테이지` : king ? '바위왕 등장' : '광산의 수호자';
  document.getElementById('mine-story-lines').textContent = lines.join('\n');
  card.classList.remove('clear');
  card.hidden = false;
  clearTimeout(mineStoryTimer);
  mineStoryTimer = setTimeout(clearMineStory, 4500);
}
