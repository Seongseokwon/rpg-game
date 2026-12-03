/* A stage choice never pauses combat or changes offline rewards. */
let blessingOfferStage = 0;
let blessingTimer = null;
function chooseStageBlessing(stage, id) {
  if (stage !== S.stage || !validBlessing(stage, id)) return false;
  clearTimeout(blessingTimer);
  blessingTimer = null;
  blessingOfferStage = 0;
  S.stageBlessing = { stage, id };
  setHidden(document.getElementById('stage-blessing'), true);
  save();
  renderStageHeading();
  return true;
}
function offerStageBlessing() {
  const stage = S.stage;
  if (stage < 2 || (S.stageBlessing?.stage === stage && validBlessing(stage, S.stageBlessing.id))) return;
  if (blessingOfferStage === stage) return;
  clearTimeout(blessingTimer);
  const choices = orderBlessings(blessingChoices(stage), S.party.map(id => HEROES[id]?.el));
  if (!choices.length) return;
  blessingOfferStage = stage;
  const container = document.getElementById('stage-blessing-choices');
  container.replaceChildren();
  for (const choice of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    const name = document.createElement('b'); name.textContent = choice.name;
    const desc = document.createElement('small'); desc.textContent = choice.description;
    button.append(name, desc);
    button.onclick = () => chooseStageBlessing(stage, choice.id);
    container.append(button);
  }
  setHidden(document.getElementById('stage-blessing'), false);
  blessingTimer = setTimeout(() => {
    if (S.stage === stage) chooseStageBlessing(stage, choices[0].id);
    else { blessingOfferStage = 0; setHidden(document.getElementById('stage-blessing'), true); }
  }, 10000);
}
