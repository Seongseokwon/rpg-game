// GS-003: only one tab may run the game. A second tab waits here (before any cloud or save code runs) and starts
// on its own once the first tab closes, so it loads the save the first tab left behind.
export function holdTabLock() {
  // shortcut: browsers without Web Locks (Safari < 15.4) run unguarded; drop when they are no longer supported.
  if (!navigator.locks) return Promise.resolve();
  const forever = () => new Promise(() => {});   // the lock lives as long as the page
  return new Promise(started => {
    navigator.locks.request('goddess-spring-game', { ifAvailable: true }, lock => {
      if (lock) { started(); return forever(); }
      const box = document.createElement('div');
      box.id = 'tab-lock';
      box.className = 'modal show';
      box.setAttribute('role', 'alertdialog');
      box.innerHTML = '<div class="box"><h3>다른 탭에서 실행 중이에요</h3><p>여신의 샘은 한 번에 한 탭에서만 할 수 있어요. 다른 탭을 닫으면 여기서 이어서 시작합니다.</p></div>';
      document.body.append(box);
      navigator.locks.request('goddess-spring-game', () => { box.remove(); started(); return forever(); });
    });
  });
}
