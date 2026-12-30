(function(){
var qs=function(s,r){return (r||document).querySelector(s)};
var store=function(k,v){try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){return null}};
var MSG={ACCOUNT_ON_HOLD:'Your account is on hold. Open the Account page in your workspace.',MAINTENANCE_MODE:'Maintenance in progress. Try again shortly.',CSRF_REJECTED:'Request blocked. Reload the page and retry.',ADMIN_LOCKED:'Admin access is locked. Wait, then retry.',PAYLOAD_TOO_LARGE:'That request is too large. Send less at once.',FEATURE_DISABLED:'This feature is off for your account.',RATE_LIMITED:'Too many requests. Wait a minute, then retry.',QUOTA_EXCEEDED:'Quota used up. It resets on your next cycle.',GOD_TIER_LIMIT:'GOD-TIER limit reached for this cycle.',WEBHOOK_FAILED:'Your webhook did not accept the data. Check its URL.',INVALID_CODE:'That code is not valid. Check it and retry.',SESSION_EXPIRED:'That code expired. Request a new one.',CODE_EXPIRED:'That code expired. Request a new one.',SIGNUP_DISABLED:'Signup is closed right now.'};
function api(path,o){
 o=o||{};var url=new URL(path,location.origin),email=store('rs_email'),body=o.body;
 if(url.pathname.indexOf('/api/') === 0&&email&&url.pathname.indexOf('/api/admin')!==0){
  if(!url.searchParams.has('email'))url.searchParams.set('email',email);
  if(body&&/\/api\/(leads\/status|leads\/bulk|auth\/device\/approve)$/.test(url.pathname))body=Object.assign({email:email},body);
 }
 return fetch(url,{method:o.method||(body?'POST':'GET'),credentials:'same-origin',cache:'no-store',headers:Object.assign({accept:'application/json'},body?{'content-type':'application/json'}:{},o.headers),body:body?JSON.stringify(body):undefined})
 .then(function(r){return r.json().catch(function(){return{}}).then(function(d){
  if(r.ok&&d.ok!==false)return d;
  var e=new Error(MSG[d.code]||d.message||d.error||'Something went wrong. Retry.');e.code=d.code;e.status=r.status;e.data=d;throw e})});
}
function alertIn(el,text){el.textContent=text;el.hidden=!text}
function pulse(el){el.classList.remove('is-confirmed');void el.offsetWidth;el.classList.add('is-confirmed')}
function busy(btn,p){btn.disabled=true;return p.finally(function(){btn.disabled=false})}
function safeNext(n){return n&&/^\/(?![\/\\])/.test(n)&&!/[\\\x00-\x1f]/.test(n)?n:'/workspace'}
function theme(t){document.documentElement.dataset.theme=t;store('rs_theme',t)}
function copy(text,el){return navigator.clipboard.writeText(text).then(function(){pulse(el)})}
var sniper={BURNING_AD_SPEND:'AD BURN',RICH_NO_WEBSITE:'RICH NO SITE',DIRECT_MOBILE:'DIRECT MOBILE',RECEPTION:'RECEPTION',labels:function(lead){return (lead.sniper_tags||[]).map(function(t){return sniper[t]||t})}};
window.RS={version:'2.2.0',qs:qs,store:store,apiFetch:api,api:{get:function(p){return api(p)},post:function(p,b){return api(p,{body:b||{}})}},note:alertIn,pulseConfirm:pulse,busy:busy,safeNext:safeNext,theme:theme,copyText:copy,sniper:sniper};
var t=qs('#theme');if(t)t.onclick=function(){theme(document.documentElement.dataset.theme==='dark'?'light':'dark')};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){});
})();
(function(){var R=window.RS;
function h(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;if(t==='button')e.type='button';return e}
R.dialog=function(cls){var d=h('dialog',cls),o=document.activeElement;document.body.appendChild(d);d.addEventListener('close',function(){d.remove();if(o)o.focus()});return d};
R.confirmDialog=function(o){return new Promise(function(res){var d=R.dialog(),y=h('button','btn btn-primary',o.action||'Continue'),n=h('button','btn','Cancel');d.append(h('h2','',o.title),h('p','',o.body),y,' ',n);y.onclick=function(){d.close('y')};n.onclick=function(){d.close()};d.addEventListener('close',function(){res(d.returnValue==='y')});d.showModal()})};
R.toast=function(m){var e=h('div','toast',m);e.setAttribute('role','status');document.body.appendChild(e);setTimeout(function(){e.remove()},2600)};
function choose(box,attr,v){[].forEach.call(box.children,function(b){b.setAttribute(attr,String(b.dataset.v===v))})}
R.pills=function(box,opts,v,cb){box.classList.add('pills');box.textContent='';opts.forEach(function(o){var b=h('button','pill',o.label);b.dataset.v=o.value;b.onclick=function(){choose(box,'aria-pressed',o.value);cb&&cb(o.value)};box.appendChild(b)});choose(box,'aria-pressed',v)};
R.tabs=function(box,cb){box.addEventListener('click',function(e){var b=e.target.closest('[data-v]');if(b){R.tabs.select(box,b.dataset.v);cb&&cb(b.dataset.v)}})};
R.tabs.select=function(box,v){choose(box,'aria-selected',v);[].forEach.call(box.children,function(b){var p=document.getElementById(b.getAttribute('aria-controls'));if(p)p.hidden=b.dataset.v!==v})};
R.labelFor=function(opts,v){var m=opts.filter(function(o){return o.value===v})[0];return m?m.label:String(v)};
function sheet(d){var g=h('div','dlg-grab'),y;d.prepend(g);g.onpointerdown=function(e){y=e.clientY;g.setPointerCapture(e.pointerId)};g.onpointermove=function(e){if(y==null)return;var dy=e.clientY-y;d.style.transform='translateY('+(dy<0?dy*.35:dy)+'px)'};g.onpointerup=function(e){var dy=e.clientY-y;y=null;d.style.transform='';if(dy>88)d.close()}}
R.picker=function(o){var t=o.trigger;t.textContent=R.labelFor(o.options,o.value||o.placeholder||'Choose');t.onclick=function(){var d=R.dialog('picker-dlg'),s=h('input','input'),l=h('div','pick-list');s.placeholder='Search';s.setAttribute('aria-label','Search options');d.append(s,l);sheet(d);
function pick(v){t.textContent=R.labelFor(o.options,v);d.close();o.onChange&&o.onChange(v)}
function draw(){var q=s.value.trim(),k=q.toLowerCase(),g;l.textContent='';o.options.forEach(function(x){if(x.label.toLowerCase().indexOf(k)<0)return;if(x.group&&x.group!==g){g=x.group;l.appendChild(h('span','label',g))}var b=h('button','pick-item',x.label);b.onclick=function(){pick(x.value)};l.appendChild(b)});
if(o.allowCustom&&q.length>=2&&!o.options.some(function(x){return x.label.toLowerCase()===k})){var c=h('button','pick-item is-custom','Use custom: "'+q+'"');c.appendChild(h('span','badge','CUSTOM'));c.onclick=function(){pick(q)};l.appendChild(c)}}
s.oninput=draw;s.onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();var f=l.querySelector('button');if(f)f.click()}};draw();d.showModal();s.focus()}};
R.otp=function(src){var box=h('div','otp'),c=[];function sync(){src.value=c.map(function(i){return i.value}).join('')}
function fill(s,n){s.replace(/\D/g,'').split('').forEach(function(x){if(c[n])c[n++].value=x});sync();c[Math.min(n,5)].focus()}
for(var n=0;n<6;n++)(function(n){var i=h('input');i.inputMode='numeric';i.setAttribute('aria-label','Digit '+(n+1));if(!n)i.autocomplete='one-time-code';i.oninput=function(){var v=i.value;i.value='';if(v)fill(v,n);else sync()};i.onkeydown=function(e){if(e.key==='Backspace'&&!i.value&&n){c[n-1].value='';c[n-1].focus();sync()}};c.push(i);box.appendChild(i)})(n);
src.type='hidden';src.after(box)};
var cfg;R.config=function(){return cfg||(cfg=R.api.get('/api/config').catch(function(e){cfg=null;throw e}))};
R.paymentRails=function(box,conf){box.textContent='';Object.keys(conf.payment_methods||{}).forEach(function(k){var m=conf.payment_methods[k],v=m.number||m.address||m.email,c=h('div','card'),b=h('button','btn','Copy');c.append(h('strong','',m.label+(m.network?' ('+m.network+')':'')),h('p','num',v||'Not configured yet'),b);b.disabled=!v;b.onclick=function(){R.copyText(v,b)};box.appendChild(c)})};
R.heartbeat=function(el){R.api.get('/api/health').then(function(){el.textContent='API online'},function(){el.textContent='API unreachable'})};
R.autoSync=function(fn){document.addEventListener('visibilitychange',function(){if(!document.hidden)fn()})};
R.pullToRefresh=function(fn){var y;addEventListener('touchstart',function(e){y=scrollY?null:e.touches[0].clientY},{passive:true});addEventListener('touchend',function(e){if(y!=null&&e.changedTouches[0].clientY-y>90)fn()})};
R.registerSW=function(){if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){})};
var code=R.qs('input#code');if(code)R.otp(code);
})();
[].forEach.call(document.querySelectorAll('.drawer'),function(d){var x,y;d.addEventListener('touchstart',function(e){x=e.touches[0].clientX;y=e.touches[0].clientY},{passive:true});d.addEventListener('touchmove',function(e){var dx=e.touches[0].clientX-x,dy=e.touches[0].clientY-y;if(Math.abs(dx)>Math.abs(dy))d.style.transform='translateX('+(dx<0?dx*.2:dx)+'px)'},{passive:true});d.addEventListener('touchend',function(e){if(d.style.transform&&e.changedTouches[0].clientX-x>88)d.classList.remove('is-open');d.style.transform=''})});
(function(){var R=window.RS,t=R.qs('#theme');
function svg(p){return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">'+p+'</svg>'}
var SUN=svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'),MOON=svg('<path d="M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z"/>'),OK=svg('<path d="M4 12l5 5L20 6"/>');
function swap(el,html){el.classList.add('icon-swap','is-out');setTimeout(function(){el.innerHTML=html;el.classList.remove('is-out')},160)}
function icon(){return document.documentElement.dataset.theme==='dark'?SUN:MOON}
if(t){t.setAttribute('aria-label','Switch theme');t.innerHTML=icon();t.onclick=function(){R.theme(document.documentElement.dataset.theme==='dark'?'light':'dark');swap(t,icon())}}
var copy=R.copyText;R.copyText=function(x,el){return copy(x,el).then(function(){if(el&&el.tagName==='BUTTON'&&!el.dataset.copied){var old=el.innerHTML;el.dataset.copied=1;swap(el,OK+' Copied');setTimeout(function(){delete el.dataset.copied;swap(el,old)},1500)}},function(){R.toast('Copy failed. Select the text instead.')})};
[].forEach.call(document.querySelectorAll('.drawer'),function(d){var s=document.createElement('div');s.className='scrim';d.before(s);s.onclick=function(){d.classList.remove('is-open')};new MutationObserver(function(){s.classList.toggle('on',d.classList.contains('is-open'))}).observe(d,{attributes:true,attributeFilter:['class']})});
[].forEach.call(document.querySelectorAll('.rs-prose p code'),function(c){if(c.textContent.length<25)return;c.className='cmd';var b=document.createElement('button');b.type='button';b.className='btn';b.textContent='Copy';b.onclick=function(){R.copyText(c.textContent,b)};c.after(b)});
})();
(function(){var R=window.RS,CK='<svg class="done-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>';
function sw(el,h){el.classList.add('icon-swap','is-out');setTimeout(function(){el.innerHTML=h;el.classList.remove('is-out')},120)}
var pc=R.pulseConfirm;R.pulseConfirm=function(el){pc(el);if(navigator.vibrate)navigator.vibrate(8);if(el&&el.tagName==='BUTTON'&&!el.dataset.done){el.dataset.done=1;var o=el.innerHTML;sw(el,CK+'Done');setTimeout(function(){sw(el,o);delete el.dataset.done},1300)}};
R.busy=function(b,p){b.disabled=true;b.classList.add('is-loading');b.setAttribute('aria-busy','true');return p.then(function(v){b.classList.remove('is-loading');b.disabled=false;b.removeAttribute('aria-busy');return v},function(e){b.classList.remove('is-loading');b.disabled=false;b.removeAttribute('aria-busy');b.classList.remove('is-shake');void b.offsetWidth;b.classList.add('is-shake');throw e})};
var nt=R.note;R.note=function(el,t){nt(el,t);if(t){el.classList.remove('is-shake');void el.offsetWidth;el.classList.add('is-shake')}};
R.countUp=function(el,to,suf){var t0=performance.now();(function f(t){var k=Math.min(1,(t-t0)/600);el.textContent=Math.round(to*(1-Math.pow(1-k,3)))+suf;if(k<1)requestAnimationFrame(f)})(t0)};
})();
(function(){var R=window.RS,rm=matchMedia('(prefers-reduced-motion:reduce)').matches;
R.scramble=function(el){if(rm||document.hidden||el.dataset.scr||document.body.classList.contains('hq'))return;var f=el.textContent,pool=f.replace(/\s/g,'')||f,t0=performance.now(),L=f.length,d=[];el.dataset.scr=1;el.setAttribute('aria-label',f);for(var i=0;i<L;i++)d.push(i*16+Math.random()*260);
(function fr(t){var e=t-t0,o='',done=true;for(var i=0;i<L;i++){var c=f[i];if(/\s/.test(c)||e>=d[i])o+=c;else{done=false;o+=pool[Math.floor(Math.random()*pool.length)]}}el.textContent=o;el.style.opacity=done?'':(Math.random()<.12?'.78':'1');if(done){el.removeAttribute('data-scr');el.style.opacity=''}else requestAnimationFrame(fr)})(t0)};
var b=R.qs('.rs-brand');if(b)[].forEach.call(b.childNodes,function(n){if(n.nodeType===3&&n.textContent.trim()){var s=document.createElement('span');s.textContent=n.textContent;b.replaceChild(s,n)}});
[].forEach.call(document.querySelectorAll('h1'),function(h){var k=h.children.length?[].slice.call(h.children):[h];k.forEach(function(x,i){setTimeout(function(){R.scramble(x)},120+i*260)})});
var br=R.qs('.rs-brand span');if(br)setTimeout(function(){R.scramble(br)},60);
if(matchMedia('(hover:hover)').matches){document.addEventListener('pointerover',function(e){var a=e.target.closest&&e.target.closest('.navl,.rs-foot a,.rs-brand');if(a){var s=a.querySelector('span')||a;if(!s.children.length)R.scramble(s)}});
document.addEventListener('pointermove',function(e){var b=e.target.closest&&e.target.closest('.btn-primary');if(!b)return;var r=b.getBoundingClientRect(),c=function(v){return Math.max(-4,Math.min(4,v*10))+'px'};b.style.setProperty('--mx',c((e.clientX-r.left)/r.width-.5));b.style.setProperty('--my',c((e.clientY-r.top)/r.height-.5))});
document.addEventListener('pointerout',function(e){var b=e.target.closest&&e.target.closest('.btn-primary');if(b){b.style.removeProperty('--mx');b.style.removeProperty('--my')}})}
var th=R.qs('#theme'),base=th&&th.onclick;if(th&&base)th.onclick=function(e){if(!document.startViewTransition||rm)return base.call(th);document.startViewTransition(function(){base.call(th)}).ready.then(function(){var root=document.documentElement;root.animate({clipPath:['inset(100% 0 0 0 round 22px 22px 0 0)','inset(0% 0 0 0 round 0px 0px 0 0)']},{duration:560,easing:'cubic-bezier(.22,1,.36,1)',pseudoElement:'::view-transition-new(root)'});root.animate({opacity:[1,.82],transform:['scale(1)','scale(.992)']},{duration:560,easing:'cubic-bezier(.22,1,.36,1)',pseudoElement:'::view-transition-old(root)'})})};
})();
(function(){var R=window.RS,q=function(s,r){return (r||document).querySelectorAll(s)};
function place(b){if(document.body.classList.contains('hq'))return;var on=b.querySelector('[aria-pressed="true"],[aria-selected="true"]'),i=b.querySelector(':scope>.ind');if(!on||!on.offsetWidth){if(i)i.style.opacity=0;return}
if(!i){i=document.createElement('div');i.className='ind';i.setAttribute('aria-hidden','true');b.prepend(i)}i.style.opacity=1;i.style.height=on.offsetHeight+'px';i.style.width=on.offsetWidth+'px';i.style.transform='translate('+on.offsetLeft+'px,'+on.offsetTop+'px)'}
var raf;function sched(b){cancelAnimationFrame(raf);raf=requestAnimationFrame(function(){place(b)})}
new MutationObserver(function(ms){ms.forEach(function(m){var b=m.target.closest&&m.target.closest('.pills,.tabs');if(b&&!(m.addedNodes[0]&&m.addedNodes[0].className==='ind'))sched(b)})}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['aria-pressed','aria-selected'],childList:true});
addEventListener('resize',function(){[].forEach.call(q('.pills,.tabs'),place)});setTimeout(function(){[].forEach.call(q('.pills,.tabs'),place)},60);
var sel='.kpis .card,.plans .card,#dossier',t;if(matchMedia('(hover:hover)').matches&&!document.body.classList.contains('hq'))document.addEventListener('pointermove',function(e){var c=e.target.closest&&e.target.closest(sel);if(!c)return;c.classList.add('spot');if(t)return;t=requestAnimationFrame(function(){t=0;var r=c.getBoundingClientRect();c.style.setProperty('--sx',e.clientX-r.left+'px');c.style.setProperty('--sy',e.clientY-r.top+'px')})});
})();
(function(){var R=window.RS;
R.toast=function(m,a){var e=document.createElement('div');e.className='toast';e.setAttribute('role','status');e.textContent=m;if(a){var b=document.createElement('button');b.type='button';b.className='btn';b.textContent=a.label;b.onclick=function(){e.remove();a.fn()};e.appendChild(b)}document.body.appendChild(e);setTimeout(function(){e.remove()},a?5200:2600)};
function fz(q,s){q=q.toLowerCase();s=s.toLowerCase();var i=0,sc=0,l=-2;for(var j=0;j<s.length&&i<q.length;j++)if(s[j]===q[i]){sc+=l===j-1?3:1;l=j;i++}return i===q.length?sc:-1}
function cmds(){var c=[['Go to Workspace','/workspace'],['Go to Docs','/docs'],['Go to Status','/status'],['Go to Changelog','/changelog'],['Run a live audit','/'],['Sign in','/login'],['Sign out','/logout']].map(function(x){return{l:x[0],f:function(){location.assign(x[1])}}});c.push({l:'Toggle theme',f:function(){var t=R.qs('#theme');if(t)t.click()}});[['#open-focus','Open focus mode'],['#add','Add a lead'],['#csv','Export CSV']].forEach(function(x){if(R.qs(x[0]))c.push({l:x[1],f:function(){R.qs(x[0]).click()}})});return c}
R.palette=function(){var d=R.dialog('pal'),i=document.createElement('input'),l=document.createElement('div'),all=cmds(),cur=0,list=[];i.className='input';i.placeholder='Type a command';i.setAttribute('aria-label','Command');d.append(i,l);
function draw(){list=all.map(function(c){return[fz(i.value,c.l),c]}).filter(function(x){return x[0]>=0}).sort(function(a,b){return b[0]-a[0]}).map(function(x){return x[1]});cur=Math.min(cur,Math.max(0,list.length-1));l.textContent='';list.forEach(function(c,k){var b=document.createElement('button');b.type='button';b.className='pick-item'+(k===cur?' is-cur':'');b.textContent=c.l;b.onclick=function(){d.close();c.f()};l.appendChild(b)})}
i.oninput=function(){cur=0;draw()};i.onkeydown=function(e){if(e.key==='ArrowDown'){e.preventDefault();cur=Math.min(list.length-1,cur+1);draw()}else if(e.key==='ArrowUp'){e.preventDefault();cur=Math.max(0,cur-1);draw()}else if(e.key==='Enter'&&list[cur]){d.close();list[cur].f()}};draw();d.showModal();i.focus()};
R.shortcuts=function(){var d=R.dialog(),h=document.createElement('h2');h.textContent='Keyboard shortcuts';d.appendChild(h);[['Ctrl/Cmd K','Command palette'],['/','Focus search'],['?','This list'],['j / k','Next / previous lead (focus mode)'],['w','Mark pitched (focus mode)']].forEach(function(r){var p=document.createElement('p'),k=document.createElement('kbd');k.textContent=r[0];p.append(k,' '+r[1]);d.appendChild(p)});d.showModal()};
addEventListener('keydown',function(e){var t=e.target,typing=/^(INPUT|TEXTAREA)$/.test(t.tagName);if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();R.palette()}else if(!typing&&!document.querySelector('dialog[open]')&&!e.metaKey&&!e.ctrlKey){if(e.key==='?'){e.preventDefault();R.shortcuts()}else if(e.key==='/'){var s=R.qs('#q')||R.qs('#a-url');e.preventDefault();s?s.focus():R.palette()}}});
})();
(function(){var R=window.RS,m=R.qs('.rs-main');
if(m){m.id='main';var s=document.createElement('a');s.className='skip';s.href='#main';s.textContent='Skip to content';document.body.prepend(s)}
var h=document.querySelectorAll('.rs-prose h2');if(h.length>2&&matchMedia('(min-width:1100px)').matches){var nav=document.createElement('nav'),io;nav.className='toc';nav.setAttribute('aria-label','On this page');[].forEach.call(h,function(x,i){x.id=x.id||'s'+i;var a=document.createElement('a');a.href='#'+x.id;a.textContent=x.textContent;nav.appendChild(a)});document.body.appendChild(nav);io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)[].forEach.call(nav.children,function(a){a.classList.toggle('on',a.getAttribute('href')==='#'+e.target.id)})})},{rootMargin:'-20% 0px -70% 0px'});[].forEach.call(h,function(x){io.observe(x)})}
var f=R.qs('#a-url'),hero=R.qs('.hero');if(f&&hero&&matchMedia('(max-width:760px)').matches){var bar=document.createElement('a');bar.className='btn btn-primary sticky-cta';bar.href='#a-url';bar.textContent='Run a live audit';bar.onclick=function(e){e.preventDefault();scrollTo({top:0});setTimeout(function(){f.focus()},350)};document.body.appendChild(bar);new IntersectionObserver(function(es){bar.classList.toggle('on',!es[0].isIntersecting)}).observe(hero)}
})();
