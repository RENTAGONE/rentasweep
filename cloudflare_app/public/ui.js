(function(){
var qs=function(s,r){return (r||document).querySelector(s)};
var store=function(k,v){try{if(v===undefined)return localStorage.getItem(k);if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){return null}};
var MSG={ACCOUNT_ON_HOLD:'Your account is on hold. Contact support.',MAINTENANCE_MODE:'Maintenance in progress. Try again shortly.',CSRF_REJECTED:'Request blocked. Reload the page and retry.',ADMIN_LOCKED:'Admin access is locked. Wait, then retry.',PAYLOAD_TOO_LARGE:'That request is too large. Send less at once.',FEATURE_DISABLED:'This feature is off for your account.',RATE_LIMITED:'Too many requests. Wait a minute, then retry.',QUOTA_EXCEEDED:'Quota used up. It resets on your next cycle.',GOD_TIER_LIMIT:'GOD-TIER limit reached for this cycle.',WEBHOOK_FAILED:'Your webhook did not accept the data. Check its URL.',INVALID_CODE:'That code is not valid. Check it and retry.',SESSION_EXPIRED:'That code expired. Request a new one.',CODE_EXPIRED:'That code expired. Request a new one.',SIGNUP_DISABLED:'Signup is closed right now.',EMAIL_NOT_CONFIGURED:'Email sign-in is not configured. Contact support.'};
function api(path,o){
 o=o||{};var url=new URL(path,location.origin),body=o.body;
 return fetch(url,{method:o.method||(body?'POST':'GET'),credentials:'same-origin',cache:'no-store',headers:Object.assign({accept:'application/json'},body?{'content-type':'application/json'}:{},o.headers),body:body?JSON.stringify(body):undefined})
 .then(function(r){return r.json().catch(function(){return{}}).then(function(d){
  if(r.ok&&d.ok!==false)return d;
  var e=new Error(MSG[d.code]||d.message||d.error||'Something went wrong. Retry.');e.code=d.code;e.status=r.status;e.data=d;throw e})});
}
function alertIn(el,text){el.textContent=text;el.hidden=!text}
function pulse(el){el.classList.remove('is-confirmed');void el.offsetWidth;el.classList.add('is-confirmed')}
function blurSwap(el,fn){if(!el){fn&&fn();return}el.classList.add('icon-swap');el.classList.add('is-out');setTimeout(function(){fn&&fn();el.classList.remove('is-out');setTimeout(function(){el.classList.remove('icon-swap')},180)},160)}
function busy(btn,p){btn.disabled=true;return p.finally(function(){btn.disabled=false})}
function safeNext(n){return n&&/^\/(?![\/\\])/.test(n)&&!/[\\\x00-\x1f]/.test(n)?n:'/workspace'}
function theme(t){document.documentElement.dataset.theme=t;store('rs_theme',t)}
function copy(text,el){return navigator.clipboard.writeText(text).then(function(){pulse(el)})}
var sniper={BURNING_AD_SPEND:'AD BURN',RICH_NO_WEBSITE:'RICH NO SITE',DIRECT_MOBILE:'DIRECT MOBILE',RECEPTION:'RECEPTION',labels:function(lead){return (lead.sniper_tags||[]).map(function(t){return sniper[t]||t})}};
window.RS={version:'2.2.0',qs:qs,store:store,apiFetch:api,api:{get:function(p){return api(p)},post:function(p,b){return api(p,{body:b||{}})}},note:alertIn,pulseConfirm:pulse,blurSwap:blurSwap,busy:busy,safeNext:safeNext,theme:theme,copyText:copy,sniper:sniper};
var t=qs('#theme');if(t)t.onclick=function(){var next=document.documentElement.dataset.theme==='dark'?'light':'dark';blurSwap(t,function(){theme(next)})};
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
R.paymentRails=function(box,conf){box.textContent='';Object.keys(conf.payment_methods||{}).forEach(function(k){var m=conf.payment_methods[k],v=m.number||m.address||m.email,c=h('div','card'),b=h('button','btn','Copy');c.append(h('strong','',m.label+(m.network?' ('+m.network+')':'')),h('p','num',v||('Live number via '+(conf.support_email||'support'))),b);b.disabled=!v;b.onclick=function(){R.blurSwap(b,function(){R.copyText(v,b).then(function(){b.textContent='Copied';setTimeout(function(){b.textContent='Copy'},1400)})})};box.appendChild(c)})};
R.heartbeat=function(el){R.api.get('/api/health').then(function(){el.textContent='Online'},function(){el.textContent='Unreachable'})};
R.autoSync=function(fn){document.addEventListener('visibilitychange',function(){if(!document.hidden)fn()})};
R.pullToRefresh=function(fn){var y;addEventListener('touchstart',function(e){y=scrollY?null:e.touches[0].clientY},{passive:true});addEventListener('touchend',function(e){if(y!=null&&e.changedTouches[0].clientY-y>90)fn()})};
R.registerSW=function(){if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){})};
addEventListener('keydown',function(e){if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();var b=h('button');R.picker({trigger:b,options:['workspace','docs','status','changelog','login'].map(function(p){return{value:p,label:p}}),onChange:function(p){location.assign('/'+p)}});b.click()}});
var code=R.qs('input#code');if(code)R.otp(code);
// Live support email and optional social links from /api/config.
function hydrate(conf){
 var email=(conf&&conf.support_email)||'';
 [].forEach.call(document.querySelectorAll('[data-support-email]'),function(el){if(!email)return;el.textContent=email;if(el.tagName==='A')el.setAttribute('href','mailto:'+email)});
 [].forEach.call(document.querySelectorAll('[data-mailto-support]'),function(el){if(email)el.setAttribute('href','mailto:'+email)});
 var socials=(conf&&conf.socials)||{};
 [].forEach.call(document.querySelectorAll('[data-social]'),function(el){var url=socials[el.getAttribute('data-social')]||'';if(/^https:\/\//i.test(url)){el.setAttribute('href',url);el.hidden=false}else{el.hidden=true;el.removeAttribute('href')}});
 [].forEach.call(document.querySelectorAll('[data-socials]'),function(box){box.hidden=!box.querySelector('[data-social]:not([hidden])')});
}
R.config().then(hydrate).catch(function(){});
// Rubber-band edge feedback on touch devices.
(function(){var main=qs('.rs-main');if(!main)return;var startY=null;
 function atTop(){return scrollY<=0}function atBottom(){return window.innerHeight+scrollY>=document.documentElement.scrollHeight-1}
 addEventListener('touchstart',function(e){startY=(atTop()||atBottom())?e.touches[0].clientY:null},{passive:true});
 addEventListener('touchmove',function(e){if(startY==null)return;var dy=e.touches[0].clientY-startY;if((atTop()&&dy>0)||(atBottom()&&dy<0)){var pull=Math.max(-18,Math.min(18,dy*0.18));main.style.transform='translateY('+pull+'px)'}},{passive:true});
 addEventListener('touchend',function(){startY=null;main.style.transform=''},{passive:true});
 addEventListener('touchcancel',function(){startY=null;main.style.transform=''},{passive:true});
})();
})();
[].forEach.call(document.querySelectorAll('.drawer'),function(d){var x,y;d.addEventListener('touchstart',function(e){x=e.touches[0].clientX;y=e.touches[0].clientY},{passive:true});d.addEventListener('touchmove',function(e){var dx=e.touches[0].clientX-x,dy=e.touches[0].clientY-y;if(Math.abs(dx)>Math.abs(dy))d.style.transform='translateX('+(dx<0?dx*.2:dx)+'px)'},{passive:true});d.addEventListener('touchend',function(e){if(d.style.transform&&e.changedTouches[0].clientX-x>88)d.classList.remove('is-open');d.style.transform=''})});
