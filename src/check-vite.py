import json,os,time,base64,struct
from urllib.parse import urljoin
from playwright.sync_api import sync_playwright
from check_env import chrome_path, save_ver
from check_build import dist,serve
SAVE_VER = save_ver()
srv=serve(dist('cloud'))
def b64(o):return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
uid='00000000-0000-0000-0000-000000000014';token=b64({'alg':'none'})+'.'+b64({'sub':uid,'exp':int(time.time())+3600,'session_id':'00000000-0000-0000-0000-000000000015'})+'.test'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=chrome_path());page=b.new_page(viewport={'width':390,'height':844});errors=[];writes=[];page.on('pageerror',lambda x:errors.append(str(x)))
 # Both builds must serve their browser icons and retain the prepared app icons.
 for kind in ('device', 'cloud'):
  icon_server = serve(dist(kind))
  icon_url = f'http://127.0.0.1:{icon_server.server_port}/'
  icon_page = b.new_page()
  icon_page.goto(icon_url, wait_until='domcontentloaded')
  links = icon_page.evaluate("""() => [...document.querySelectorAll('link[rel=icon], link[rel=apple-touch-icon]')].map(link => ({href: link.href, size: link.sizes.value}))""")
  expected = {'16x16': 16, '32x32': 32, '180x180': 180}
  assert {link['size'] for link in links} == set(expected), (kind, links)
  files = [(link['href'], expected[link['size']]) for link in links]
  for name, size in [('icon-192',192), ('icon-512',512), ('icon-maskable-512',512)]:
   matches = list((dist(kind) / 'assets').glob(name + '-*.png'))
   assert len(matches) == 1, (kind, name, matches)
   files.append((urljoin(icon_url, 'assets/' + matches[0].name), size))
  for path, size in files:
   response = icon_page.request.get(path)
   data = response.body()
   assert response.ok and data[:8] == b'\x89PNG\r\n\x1a\n' and struct.unpack('>II', data[16:24]) == (size,size), (kind, path, response.status)
  icon_page.close(); icon_server.shutdown()
 print('PASS device and cloud app icons are served at the expected sizes')
 rank={'nick':None,'mode':None}
 def route(r):
  u=r.request.url
  if '/auth/v1/signup' in u:r.fulfill(status=200,json={'access_token':token,'refresh_token':'test-refresh','expires_in':3600,'expires_at':int(time.time())+3600,'token_type':'bearer','user':{'id':uid,'is_anonymous':True,'app_metadata':{},'user_metadata':{},'aud':'authenticated'}})
  elif 'operation=leaderboard' in u and rank['mode']=='error':r.fulfill(status=500,json={'error':'storage_error'})
  elif 'operation=leaderboard' in u and rank['mode']=='hang':pass   # never answered: the panel's own timeout ends it
  elif 'operation=leaderboard' in u:
   board='power' if 'board=power' in u else 'stage'
   me={'nickname':rank['nick'],'rank':2 if rank['nick'] else None,'score':'4321','detail':{'stage':3,'step':7,'power_ver':1}} if rank['nick'] else {'nickname':None,'rank':None}
   top=[{'rank':1,'nickname':'샘빛용사','score':'98765' if board=='power' else '1205','detail':{'stage':12,'step':5,'power_ver':1}},
        {'rank':2,'nickname':rank['nick'] or '두번째','score':'4321' if board=='power' else '307','detail':{'stage':3,'step':7,'power_ver':1}},
        {'rank':3,'nickname':'Roro2026','score':'1200' if board=='power' else '205','detail':{'stage':2,'step':5,'save_ver':6,'power_ver':1}},
        {'rank':4,'nickname':'모험가','score':'500','detail':{'stage':1,'step':5,'power_ver':1}}]
   # #92: two above and two below, well outside the top list, so the panel shows the near block.
   near=[{'rank':119+i,'nickname':'이웃%d'%i,'score':'9','detail':{'stage':3,'step':7,'power_ver':1},'me':i==2} for i in range(5)] if rank['nick'] else []
   r.fulfill(status=200,json={'top':top,'me':me,'near':near,'guest':False})
  elif 'operation=nickname' in u:
   rank['nick']=r.request.post_data_json['nickname'];r.fulfill(status=200,json={'nickname':rank['nick']})
  elif '/functions/v1/save' in u:
   if 'operation=activate' in u: r.fulfill(status=200,json={'active':True})
   else:
    if r.request.method=='POST': writes.append(r.request.post_data_json)
    r.fulfill(status=200,json={'save':None} if r.request.method=='GET' else {'revision':len(writes),'server_time':'now'})
  else:r.fulfill(status=404,json={})
 page.route('https://example.invalid/**',route)
 page.goto(f'http://127.0.0.1:{srv.server_port}/');page.wait_for_function("document.getElementById('cloud-start') && !document.getElementById('cloud-guest').disabled",timeout=15000)
 assert page.locator('#cloud-start').is_visible()
 assert page.locator('#cloud-google').is_visible()
 page.set_viewport_size({'width':375,'height':667})
 assert page.locator('#cloud-guest').is_visible()
 assert page.locator('#cloud-guest').bounding_box()['y'] + page.locator('#cloud-guest').bounding_box()['height'] <= 667
 page.set_viewport_size({'width':390,'height':844})
 page.locator('#cloud-guest').click();page.wait_for_function("document.getElementById('cloud-start').hidden",timeout=15000);page.wait_for_timeout(1500)
 page.evaluate("document.getElementById('intro').hidden || document.getElementById('intro-skip').click()")  # #194: new-game story cards
 assert page.locator('#field').is_visible()
 assert page.evaluate('window.__CLOUD_SAVE_KEY') == 'goddess-spring-account-v1:' + uid
 assert page.locator('#avatar').evaluate('(e) => e.complete && e.naturalWidth > 0')
 page.locator('[data-tab=enhance]').click()  # a new player's shop tab is locked until stage 5 (#59 C-4)
 assert page.locator('#pane-enhance').is_visible()
 assert page.evaluate('window.__gs === undefined')
 assert not errors, errors
 assert page.locator('#cloud-state').inner_text() == '클라우드 연결됨'
 # The cloud badge must not sit on top of any HUD button (it once covered settings).
 assert page.evaluate("""() => [...document.querySelectorAll('#hud-actions button')].filter(b => !b.hidden).every(b => {
   const r = b.getBoundingClientRect();
   return [[.5,.15],[.5,.5],[.15,.5],[.85,.5]].every(([x,y]) => b.contains(document.elementFromPoint(r.left + r.width*x, r.top + r.height*y)));
 })"""), 'a HUD button is covered'
 # Ordinary five-second local saves must not upload every five seconds.
 page.wait_for_timeout(6500)
 assert not writes, 'periodic local save triggered a cloud write'
 page.evaluate("window.dispatchEvent(new Event('pagehide'))")
 page.wait_for_function('document.getElementById("cloud-state").textContent === "클라우드 저장됨"',timeout=5000)
 assert writes and writes[0]['data']['ver'] == SAVE_VER
 assert writes[0]['base_revision'] == 0
 previous_writes = len(writes)
 page.evaluate('window.__persistGame()')
 page.wait_for_timeout(3500)
 assert len(writes) > previous_writes, 'important change was not uploaded'
 print('PASS Vite build: splash, guest login, assets and game')
 # #34 leaderboard: trophy HUD button, nickname rules, my rank, tabs, no page scroll
 assert page.locator('#btn-rank').is_visible() and page.locator('#btn-rank img').evaluate('(e) => e.complete && e.naturalWidth > 0')
 page.locator('#btn-rank').click();page.wait_for_selector('#rank-nick')
 page.fill('#rank-nick','가');page.click('#rank-nick-form button')
 assert '2~10' in page.locator('#rank-nick-err').inner_text()
 assert rank['nick'] is None, 'invalid nickname reached the server'
 page.fill('#rank-nick','샘빛로로');page.click('#rank-nick-form button')
 page.wait_for_function("document.getElementById('rank-me').textContent.includes('내 순위')",timeout=5000)
 # Selectors are scoped to #rank-list: the #92 near block below holds .rank-row elements too.
 assert rank['nick']=='샘빛로로' and page.locator('#rank-list .rank-row').count()==4 and page.locator('#rank-list .rank-row.mine').count()==1
 for place in (1,2,3):
  medal=page.locator(f'#rank-list .rank-row.r{place} .rank-no img')
  medal.wait_for(state='visible')
  page.wait_for_function('(img) => img.complete && img.naturalWidth > 0', arg=medal.element_handle())
  assert page.locator(f'#rank-list .rank-row.r{place} .rank-no').inner_text()==f'{place}위'
 assert page.locator('#rank-list .rank-row').nth(3).locator('.rank-no').inner_text()=='4위'
 positions=[page.locator(f'#rank-list .rank-row.r{place}').bounding_box() for place in (1,2,3)]
 assert positions[1]['x'] < positions[0]['x'] < positions[2]['x']
 assert positions[0]['y'] < positions[1]['y'] < positions[2]['y']
 page.set_viewport_size({'width':320,'height':580})
 # The tutorial bubble is placed from a measured rect and only moves on the next renderUI after a resize, so
 # measuring straight away reads its old position and fails on a bubble, not on the ranking panel.
 page.wait_for_function("document.scrollingElement.scrollWidth <= innerWidth", timeout=5000)
 assert all(page.locator(f'#rank-list .rank-row.r{place} .rank-name').is_visible() for place in (1,2,3))
 page.set_viewport_size({'width':390,'height':844})
 assert page.locator('#rank-list .rank-row').first.locator('.rank-score').inner_text()=='12-4'
 assert page.locator('#rank-list .rank-row').nth(2).locator('.rank-score').inner_text()=='2-5'
 # #92: the two ranks above and below, with the player marked, shown because they sit outside the top list.
 assert page.locator('#rank-near-wrap').is_visible(), 'near ranks not shown'
 assert page.locator('#rank-near .rank-row').count()==5 and page.locator('#rank-near .rank-row.mine').count()==1
 assert page.locator('#rank-near .rank-row.mine .rank-no').inner_text()=='121위'
 page.locator('#rank-tabs [data-board=power]').click();page.wait_for_function("document.querySelector('#rank-list .rank-row .rank-score')?.textContent === '9.9만'",timeout=5000)
 assert page.evaluate('document.scrollingElement.scrollHeight <= innerHeight + 1'), 'ranking panel made the page scroll'
 page.screenshot(path=os.environ.get('RANK_SHOT','/dev/null'),type='png') if os.environ.get('RANK_SHOT') else None
 # #251: a failed or unanswered request ends with a retry button instead of staying on "불러오는 중…".
 rank['mode']='error';page.locator('#rank-tabs [data-board=stage]').click()
 page.wait_for_selector('#rank-list #rank-retry',timeout=5000)
 rank['mode']='hang';page.click('#rank-retry')
 page.wait_for_function("document.querySelector('#rank-list .rank-empty')?.textContent.includes('불러오는 중')",timeout=3000)
 page.wait_for_selector('#rank-list #rank-retry',timeout=15000)
 rank['mode']=None;page.click('#rank-retry')
 page.wait_for_function("document.querySelectorAll('#rank-list .rank-row').length===4",timeout=5000)
 page.locator('#rank-close').click();assert page.locator('#rank-overlay').is_hidden()
 print('PASS leaderboard: trophy button, nickname rules, my rank, tabs, retry after a failure or timeout')
 # #34: a device clock pushed 8h ahead must not pay offline rewards; server time wins.
 real=time.time();ahead=8*3600
 tok2=b64({'alg':'none'})+'.'+b64({'sub':uid,'exp':int(real+ahead+7200),'session_id':'00000000-0000-0000-0000-000000000015'})+'.test'
 iso=lambda t:time.strftime('%Y-%m-%dT%H:%M:%S',time.gmtime(t))+'.000Z'
 saved={'ver':4,'stage':3,'step':5,'highest':{'stage':3,'step':4},'gold':777,'lastSeen':int((real-60)*1000),'party':['roro'],'owned':{'roro':{'star':1,'shards':0}}}
 ctx=b.new_context(viewport={'width':390,'height':844});ctx.add_init_script(f'(() => {{ const real = Date.now; Date.now = () => real() + {ahead*1000}; }})()')
 pg=ctx.new_page();errs=[];pg.on('pageerror',lambda x:errs.append(str(x)))
 def route2(r):
  u=r.request.url
  if '/auth/v1/signup' in u:r.fulfill(status=200,json={'access_token':tok2,'refresh_token':'test-refresh','expires_in':3600*12,'expires_at':int(real+ahead+7200),'token_type':'bearer','user':{'id':uid,'is_anonymous':True,'app_metadata':{},'user_metadata':{},'aud':'authenticated'}})
  elif 'operation=activate' in u:r.fulfill(status=200,json={'active':True})
  elif '/functions/v1/save' in u and r.request.method=='GET':r.fulfill(status=200,json={'save':{'revision':3,'save_ver':4,'data':saved,'device_id':None,'server_saved_at':iso(real-60)},'server_time':iso(time.time())})
  elif '/functions/v1/save' in u:r.fulfill(status=200,json={'revision':4,'server_time':iso(time.time())})
  else:r.fulfill(status=404,json={})
 pg.route('https://example.invalid/**',route2)
 pg.goto(f'http://127.0.0.1:{srv.server_port}/');pg.wait_for_function("!document.getElementById('cloud-guest').disabled",timeout=15000)
 pg.locator('#cloud-guest').click();pg.wait_for_function("document.getElementById('cloud-start').hidden",timeout=15000);pg.wait_for_timeout(1500)
 assert not pg.evaluate("document.getElementById('offline-modal').open"), 'forwarded device clock paid an offline reward'
 offset=pg.evaluate('window.__clockOffset')
 assert offset is not None and abs(offset + ahead*1000) < 60000, offset
 assert not errs, errs
 print('PASS forwarded device clock: server time used, no offline reward')
 ctx.close()
 # #34: account deletion asks twice, deletes on the server, clears this account on the device, returns to the start screen.
 ctx=b.new_context(viewport={'width':390,'height':844});pg=ctx.new_page();errs=[];pg.on('pageerror',lambda x:errs.append(str(x)))
 deleted={'n':0}
 def route3(r):
  u=r.request.url
  if '/auth/v1/signup' in u:r.fulfill(status=200,json={'access_token':token,'refresh_token':'test-refresh','expires_in':3600,'expires_at':int(time.time())+3600,'token_type':'bearer','user':{'id':uid,'is_anonymous':True,'app_metadata':{},'user_metadata':{},'aud':'authenticated'}})
  elif '/auth/v1/logout' in u:r.fulfill(status=204,body='')
  elif 'operation=activate' in u:r.fulfill(status=200,json={'active':True})
  elif 'operation=delete_account' in u:
   assert r.request.method=='POST' and r.request.post_data_json=={'confirm':'delete'}
   deleted['n']+=1;r.fulfill(status=200,json={'deleted':True})
  elif '/functions/v1/save' in u and r.request.method=='GET':r.fulfill(status=200,json={'save':None,'server_time':time.strftime('%Y-%m-%dT%H:%M:%S.000Z',time.gmtime())})
  elif '/functions/v1/save' in u:r.fulfill(status=200,json={'revision':1,'server_time':'now'})
  else:r.fulfill(status=404,json={})
 pg.route('https://example.invalid/**',route3)
 pg.goto(f'http://127.0.0.1:{srv.server_port}/');pg.wait_for_function("!document.getElementById('cloud-guest').disabled",timeout=15000)
 pg.evaluate("localStorage.setItem('goddess-spring-v03', JSON.stringify({ver:4,gold:31337}))")  # device-only progress must survive
 pg.locator('#cloud-guest').click();pg.wait_for_function("document.getElementById('cloud-start').hidden",timeout=15000);pg.wait_for_timeout(1200)
 key='goddess-spring-account-v1:'+uid
 pg.evaluate('window.__persistGame()');assert pg.evaluate(f"localStorage.getItem('{key}') !== null")
 pg.locator('#btn-settings').click();assert pg.locator('#cloud-delete').is_visible()
 pg.locator('#cloud-delete').click();assert pg.locator('#cloud-delete-yes').is_visible() and deleted['n']==0, 'deleted without a second confirmation'
 pg.locator('#cloud-delete-no').click();assert pg.locator('#cloud-delete-confirm').is_hidden()
 pg.locator('#cloud-delete').click();pg.locator('#cloud-delete-yes').click()
 pg.wait_for_function("document.getElementById('cloud-start') && !document.getElementById('cloud-start').hidden && document.getElementById('cloud-start-status').textContent.includes('삭제')",timeout=15000)
 assert deleted['n']==1
 pg.wait_for_timeout(1500)
 assert pg.evaluate(f"localStorage.getItem('{key}')") is None, 'deleted account save came back on this device'
 assert pg.evaluate("Object.keys(localStorage).filter(k => k.startsWith('goddess-spring-cloud-v1:') && k.includes('{0}')).length".format(uid))==0
 assert pg.evaluate("JSON.parse(localStorage.getItem('goddess-spring-v03')).gold")==31337, 'device-only progress was touched'
 assert not errs, errs
 print('PASS account deletion: two-step confirm, server delete, account data cleared, device-only progress kept')
 ctx.close()
 b.close()
srv.shutdown()
