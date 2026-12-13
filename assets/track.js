/* ONO — analytics: PostHog + Meta Pixel (PageView, ViewContent, OpenApp, Contact). Booking CTAs go to the ONO web app
   (https://app.ono.fitness) with the PostHog ids, Meta _fbp/_fbc and ad click ids, so website and app are one journey.
   Meta Lead is fired by the app when a booking is confirmed, and here only for links marked data-lead (partner gym WhatsApp bookings). Events: $pageview/$pageleave (auto), cta_clicked, plan_selected,
   audience_toggled, format_viewed, hero_slide_viewed, faq_opened, section_viewed, scroll_depth,
   nav_clicked, internal_link_clicked, outbound_link_clicked, contact_copied, menu_opened */
(function(){
  var ph=function(){ return window.posthog; };
  function fb(kind,ev,params,id){ try{ if(!window.fbq) return; if(id) window.fbq(kind,ev,params||{},{eventID:id}); else window.fbq(kind,ev,params||{}); }catch(e){} }
  function eid(){ return 'ono_'+Date.now().toString(36)+Math.random().toString(36).slice(2,8); }
  var PRICE={trial:{solo:999,duo:1499},starter:{solo:2999,duo:3999},regular:{solo:5999,duo:7999}};
  function cap(ev,props,instant){ try{ var p=ph(); if(p&&p.capture) p.capture(ev,props||{},instant?{send_instantly:true,transport:'sendBeacon'}:undefined); }catch(e){} }

  // ---- page context (super properties on every event)
  var path=location.pathname.replace(/index\.html$/,'');
  var slug=path.replace(/^\/|\/$/g,'');
  var type='home', area=null, format=null, city=null;
  if(slug.indexOf('personal-trainer-')===0){ type='area'; area=slug.replace('personal-trainer-',''); }
  else if(/-at-home$|^couples-training$/.test(slug)){ type='format'; format=slug.replace(/-at-home$/,''); }
  else if(/^(terms|privacy)$/.test(slug)){ type='legal'; }
  else if(slug==='contact'){ type='contact'; }
  else if(slug){ type='other'; }
  var eb=document.querySelector('.sp-hero .eyebrow'); if(type==='area'&&eb) city=eb.textContent.trim();
  var ctx={page_type:type,page_slug:slug||'home',page_area:area,page_format:format,page_city:city};
  // keep UTM / click ids visible on every event of this session (PostHog also stores $initial_* & $entry_*)
  var q=new URLSearchParams(location.search), utm={};
  ['utm_source','utm_medium','utm_campaign','utm_term','utm_content','gclid','fbclid','gbraid','wbraid'].forEach(function(k){ if(q.get(k)) utm[k]=q.get(k); });
  try{ var p=ph(); if(p){ p.register(ctx); if(Object.keys(utm).length) p.register_for_session(utm); } }catch(e){}

  // ---- attribution memory: first touch (90 days) + latest ad touch (30 days), handed to the app on click
  var AK=['utm_source','utm_medium','utm_campaign','utm_term','utm_content','gclid','gbraid','wbraid','fbclid'];
  function lsGet(k){ try{ return JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ return null; } }
  function lsSet(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
  var NOW=Date.now(), DAY=864e5;
  (function(){ var ft=lsGet('ono_ft'); var t={ts:NOW,landing:slug||'home',referrer:document.referrer&&document.referrer.indexOf(location.host)<0?document.referrer.slice(0,200):''};
    if(!ft||NOW-(ft.ts||0)>90*DAY) lsSet('ono_ft',t);
    if(Object.keys(utm).length){ for(var k in utm) t[k]=utm[k]; lsSet('ono_lt',t); } })();
  function lastTouch(){ var t=lsGet('ono_lt'); return t&&NOW-(t.ts||0)<30*DAY?t:{}; }
  function cookie(n){ var m=document.cookie.match('(?:^|; )'+n+'=([^;]*)'); return m?decodeURIComponent(m[1]):null; }
  // build the app link: PostHog ids (same person/session in the app), Meta browser ids, ad click ids, where the click came from
  function appUrl(a,loc){
    var u; try{ u=new URL(a.href); }catch(e){ return null; }
    var sp=u.searchParams, p=ph();
    try{ if(p&&p.get_distinct_id){ var d=p.get_distinct_id(); if(d) sp.set('ph_did',d); var s=p.get_session_id&&p.get_session_id(); if(s) sp.set('ph_sid',s); } }catch(e){}
    var fbp=cookie('_fbp'), fbc=cookie('_fbc'); if(fbp) sp.set('fbp',fbp); if(fbc) sp.set('fbc',fbc);
    var t=lastTouch(); AK.forEach(function(k){ var v=utm[k]||t[k]; if(v) sp.set(k,v); });
    var ft=lsGet('ono_ft'); if(ft&&ft.landing) sp.set('first_page',ft.landing);
    if(loc) sp.set('ref_cta',loc); if(area) sp.set('area',area); if(format) sp.set('format',format);
    return u.toString();
  }

  if(type==='format'||type==='area'||type==='other'){ fb('track','ViewContent',{content_name:document.title.split(' | ')[0],content_category:type,content_ids:[slug],page_area:area,page_format:format}); }

  // ---- where on the page an element sits
  function where(el){
    if(el.closest('header.nav')) return 'header';
    if(el.closest('footer')) return 'footer';
    if(el.closest('.plan')) return 'plan_card';
    if(el.closest('.hero')) return 'hero';
    if(el.closest('.sp-hero')) return 'page_hero';
    if(el.closest('.sp-cta')) return 'page_cta';
    if(el.closest('.ct-grid')) return 'contact_card';
    var s=el.closest('section[id],main[id],div[id]'); return s?s.id:'body';
  }
  function label(el){ return (el.getAttribute('aria-label')||el.textContent||'').replace(/\s+/g,' ').replace('→','').trim().slice(0,80); }
  function audMode(){ var b=document.querySelector('.pay-seg button[aria-pressed="true"]'); return b?(b.dataset.v==='duo'?'couple':'one_on_one'):null; }

  // ---- clicks
  document.addEventListener('click',function(e){
    var a=e.target.closest('a,button'); if(!a) return;
    var href=a.getAttribute('href')||'', loc=where(a), txt=label(a);
    if(a.hasAttribute('data-gym-direct')){ cap('gym_direct_clicked',{target:/instagram/.test(href)?'instagram':'whatsapp',page_slug:slug},true); return; }
    if(a.hasAttribute('data-app')){
      var pc=a.closest('.plan'), pr0={cta_location:loc,cta_text:txt,channel:'app'};
      if(pc){ pr0.plan=pc.dataset.plan; pr0.audience=audMode(); cap('plan_selected',{plan:pr0.plan,audience:pr0.audience,cta_location:loc}); }
      var fx0=document.getElementById('fxName'); if(loc==='training'&&fx0) pr0.format_shown=fx0.textContent;
      var id0=eid(); pr0.event_id=id0;
      cap('cta_clicked',pr0,true);
      var mp0={content_name:txt,content_category:loc,page_type:type,page_slug:slug||'home',currency:'INR'};
      if(area) mp0.area=area; if(format) mp0.format=format;
      if(pr0.plan){ mp0.content_name=pr0.plan+' plan'; mp0.plan=pr0.plan; mp0.audience=pr0.audience; var v0=(PRICE[pr0.plan]||{})[pr0.audience==='couple'?'duo':'solo']; if(v0) mp0.value=v0; }
      fb('trackCustom','OpenApp',mp0,id0);
      var au=appUrl(a,loc); if(au) a.href=au;
      return;
    }
    if(/wa\.me|api\.whatsapp|tel:|mailto:/.test(href)){
      var plan=a.closest('.plan'), props={cta_location:loc,cta_text:txt,channel:/wa\.me|whatsapp/.test(href)?'whatsapp':(href.indexOf('tel:')===0?'phone':'email')};
      if(plan){ props.plan=plan.dataset.plan; props.audience=audMode(); cap('plan_selected',{plan:props.plan,audience:props.audience,cta_location:loc}); }
      var fx=document.getElementById('fxName'); if(loc==='training'&&fx) props.format_shown=fx.textContent;
      var lead=a.hasAttribute('data-lead'); if(lead){ props.lead=true; props.gym_plan=a.dataset.plan||null; if(a.dataset.value) props.value=+a.dataset.value; }
      var id=eid(); props.event_id=id;
      cap('cta_clicked',props,true);
      var mp={content_name:txt,content_category:loc,page_type:type,page_slug:slug||'home',currency:'INR'};
      if(area) mp.area=area; if(format) mp.format=format;
      if(props.plan){ mp.content_name=props.plan+' plan'; mp.plan=props.plan; mp.audience=props.audience; var pr=(PRICE[props.plan]||{})[props.audience==='couple'?'duo':'solo']; if(pr) mp.value=pr; }
      if(lead){ var lm={content_name:props.gym_plan||txt,content_category:loc,page_slug:slug||'home',currency:'INR',channel:props.channel}; if(props.value) lm.value=props.value; fb('track','Lead',lm,id); }
      else fb('track','Contact',{content_category:loc,channel:props.channel});
      return;
    }
    if(a.matches('.pay-seg button')){ cap('audience_toggled',{audience:a.dataset.v==='duo'?'couple':'one_on_one'}); return; }
    if(a.matches('.fx-tabs button')){ cap('format_viewed',{format:label(a).replace(/^\d+\s*/,'').replace(/\s*(Core|Intervals|Endurance|Hybrid|Calm|Range|Duo)$/,''),trigger:'tab_click'}); return; }
    if(a.matches('.hero-tabs button')){ cap('hero_slide_viewed',{slide:txt,trigger:'tab_click'}); return; }
    if(a.matches('.burger')){ if(a.getAttribute('aria-expanded')!=='true') cap('menu_opened',{}); return; }
    if(a.matches('.copy')){ var vt=/@/.test(a.dataset.copy||'')?'email':'phone'; cap('contact_copied',{value_type:vt,cta_location:loc}); fb('track','Contact',{content_category:loc,channel:vt+'_copy'}); return; }
    if(!href) return;
    if(/^https?:\/\//.test(href) && href.indexOf(location.host)<0){ cap('outbound_link_clicked',{url:href,link_text:txt,cta_location:loc},true); return; }
    if(loc==='header'||loc==='footer'){ cap('nav_clicked',{target:href,link_text:txt,nav:loc}); return; }
    cap('internal_link_clicked',{target:href,link_text:txt,cta_location:loc});
  },true);
  // middle-click / long-press / new tab: decorate before the browser reads the link
  ['pointerdown','contextmenu'].forEach(function(t){ document.addEventListener(t,function(e){ var a=e.target.closest&&e.target.closest('a[data-app]'); if(a){ var u=appUrl(a,where(a)); if(u) a.href=u; } },true); });

  // ---- FAQ opens
  document.querySelectorAll('details').forEach(function(d){ d.addEventListener('toggle',function(){ if(d.open){ var s=d.querySelector('summary'); cap('faq_opened',{question:s?s.textContent.trim():'',faq_location:where(d)}); } }); });

  // ---- sections seen (funnel steps)
  if('IntersectionObserver' in window){
    var seen={};
    var io=new IntersectionObserver(function(en){ en.forEach(function(x){ if(x.isIntersecting){ var id=x.target.id||x.target.dataset.trackSection; if(id&&!seen[id]){ seen[id]=1; cap('section_viewed',{section:id}); if(id==='pricing'||id==='plans') fb('track','ViewContent',{content_name:'Plans & pricing',content_category:'pricing',page_slug:slug||'home'}); } io.unobserve(x.target); } }); },{threshold:.35});
    document.querySelectorAll('main section[id], #plans').forEach(function(s){ io.observe(s); });
  }

  // ---- scroll depth
  var marks=[25,50,75,100], hit={};
  function onScroll(){ var h=document.documentElement, max=h.scrollHeight-innerHeight; if(max<=0) return; var pct=Math.round(scrollY/max*100);
    marks.forEach(function(m){ if(pct>=m&&!hit[m]){ hit[m]=1; cap('scroll_depth',{percent:m}); } }); }
  addEventListener('scroll',function(){ if(onScroll.t) return; onScroll.t=setTimeout(function(){ onScroll.t=0; onScroll(); },300); },{passive:true});
})();
