(function(){
 const KEY='app_visual_theme';
 function setTheme(theme){
   const value=theme==='dark'?'dark':'light';
   document.documentElement.setAttribute('data-theme',value);
   try{localStorage.setItem(KEY,value)}catch(e){}
   document.querySelectorAll('[data-theme-choice]').forEach(el=>{
     const active=el.getAttribute('data-theme-choice')===value;
     el.classList.toggle('tema-ativo',active);
     el.setAttribute('aria-pressed',String(active));
   });
   const meta=document.querySelector('meta[name="theme-color"]');
   if(meta)meta.setAttribute('content',value==='dark'?'#090d0b':'#103a26');
 }
 let initial='dark';
 try{initial=localStorage.getItem(KEY)||'dark'}catch(e){}
 setTheme(initial);
 document.addEventListener('DOMContentLoaded',function(){setTheme(initial)});
 document.addEventListener('click',function(ev){
   const btn=ev.target.closest('[data-theme-choice]');
   if(btn)setTheme(btn.getAttribute('data-theme-choice'));
 });
 window.AppVisualTheme={set:setTheme,get:function(){return document.documentElement.getAttribute('data-theme')||'dark'}};
})();
