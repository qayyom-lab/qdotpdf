/* "Go to top" button. Stage 1.48: on phones it is a small round arrow (no "Top" word); on every
   screen it rises above a bar stuck to the bottom of the screen (such as "Save Changes"), and it
   steps out of the way while a button or link of the page is right under it. */
// Footer year: the pages say 2027; from the next January on, the visitor's calendar moves it forward.
(()=>{
  const now=new Date().getFullYear();
  for(const el of document.querySelectorAll(".sf-copy"))el.textContent=el.textContent.replace(/\d{4}/,y=>now>Number(y)?now:y);
})();
(()=>{
  const b=document.createElement("button");
  b.type="button";b.className="go-top";b.setAttribute("aria-label","Go to top");b.title="Go to top";
  b.innerHTML='<span class="go-top-dot" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg></span><span class="go-top-text">Top</span>';
  document.body.appendChild(b);
  const CLICKABLE='button,a[href],input,select,textarea,label,summary,[role="button"],[role="menuitem"],[contenteditable="true"]';
  const isBar=el=>{
    for(let e=el;e&&e!==document.body&&e!==document.documentElement;e=e.parentElement){
      if(e===b||e.classList.contains("qd-consent"))return null;
      const p=getComputedStyle(e).position;
      if(p==="fixed"||p==="sticky")return e;
    }
    return null;
  };
  // Look under the button's spot, with the button itself out of the way.
  const under=(x,y)=>{const els=document.elementsFromPoint(x,y);return els.filter(e=>e!==b&&!b.contains(e));};
  let queued=false;
  const place=()=>{
    queued=false;
    const show=window.scrollY>320;
    b.classList.toggle("is-visible",show);
    if(!show){b.classList.remove("go-top-away");return;}
    b.style.bottom="";
    const base=b.getBoundingClientRect();
    const cx=base.left+base.width/2,h=window.innerHeight;
    // 1) A bar stuck to the bottom edge (Save Changes, action bars): sit just above it.
    let lift=0;
    for(const x of [cx,base.left+4,base.right-4]){
      for(const e of under(x,Math.min(h-2,base.top+base.height/2))){
        const bar=isBar(e);
        if(bar){const r=bar.getBoundingClientRect();if(r.bottom>=h-24&&r.top>h*0.5)lift=Math.max(lift,h-r.top+10);break;}
      }
    }
    if(lift)b.style.bottom=lift+"px";
    // 2) A button or link of the page right under it: step aside until the spot is clear.
    const r=b.getBoundingClientRect();
    let busy=false;
    for(const [x,y] of [[r.left+r.width/2,r.top+r.height/2],[r.left+3,r.top+3],[r.right-3,r.top+3],[r.left+3,r.bottom-3],[r.right-3,r.bottom-3]]){
      const top=under(x,y)[0];
      if(top&&top.closest(CLICKABLE)&&!top.closest(".qd-consent")){busy=true;break;}
    }
    b.classList.toggle("go-top-away",busy);
  };
  const sync=()=>{if(!queued){queued=true;requestAnimationFrame(place);}};
  window.addEventListener("scroll",sync,{passive:true});
  window.addEventListener("resize",sync);
  new MutationObserver(sync).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden","class"]});
  b.addEventListener("click",()=>window.scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"}));
  sync();
})();
