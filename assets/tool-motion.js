/* Stage 1.40: animated drop-zone Q for each tool (QDOT-MOTION-140, approved 11 Dec 2026).
   Each tool acts out its job inside the traced QdotPDF Q, then the orange dot pops and a tick draws.
   Plays twice and rests on the tick; plays again on hover or when a file is dragged over the drop box.
   Visitors with "reduce motion" see the resting picture only. Pure SVG + CSS, no images. */
(() => {
  'use strict';
  const PAGE = {
    'merge-pdf':'merge','split-pdf':'split','organize-pdf':'organize','rotate-pdf':'rotate','extract-pdf-pages':'extract',
    'delete-pdf-pages':'delete','add-blank-page-to-pdf':'blank','compress-pdf':'compress','resize-pdf':'resize','crop-pdf':'crop',
    'ocr-pdf':'ocr','grayscale-pdf':'grayscale','multiple-pages-per-sheet':'perSheet','booklet-pdf':'booklet',
    'pdf-to-jpg':'toJpg','pdf-to-png':'toPng','pdf-to-webp':'toWebp','pdf-to-text':'toText','pdf-to-word':'toWord','pdf-to-excel':'toExcel','pdf-to-powerpoint':'toPpt','excel-to-pdf':'excelTo','word-to-pdf':'wordTo','powerpoint-to-pdf':'pptTo','images-to-pdf':'imgsTo',
    'jpg-to-pdf':'jpgTo','png-to-pdf':'pngTo','webp-to-pdf':'webpTo','text-to-pdf':'textTo','edit-pdf':'edit','sign-pdf':'sign',
    'fill-pdf-forms':'forms','flatten-pdf':'flatten','add-page-numbers-to-pdf':'numbers','watermark-pdf':'watermark',
    'compare-pdf':'compare','protect-pdf':'protect','unlock-pdf':'unlock','redact-pdf':'redact','pdf-metadata':'meta'
  };
  const slug = (location.pathname.split('/').pop() || '').replace(/\.html?$/, '');
  const ID = PAGE[slug];
  if (!ID) return;

  const CYCLE = 5000, REST = 4450; // rest at 89% of a cycle: drawing shown, dot back to size, tick drawn
  const T='#0a979f',TD='#087c79',O='#ff9100',G='#cfdde3',TI='#e6f6f4',R='#e5484d';
  const K=(an,v='',c='')=>`class="k ${an} ${c}" style="${v}"`;
  const g=(a,c)=>`<g ${a}>${c}</g>`;
  const page=(x,y,w,h,inner='',dash=0)=>{const f=w*.28,x0=x-w/2,y0=y-h/2;return `<path d="M${x0} ${y0}h${w-f}l${f} ${f}v${h-f}h${-w}z" fill="#fff" stroke="${T}" stroke-width="2" stroke-linejoin="round"${dash?' stroke-dasharray="4 3"':''}/><path d="M${x0+w-f} ${y0}v${f}h${f}" fill="${TI}" stroke="${T}" stroke-width="2" stroke-linejoin="round"/>${inner}`};
  const lines=(x,y,w,h,n=3,col=G,start=.3)=>{let s='';for(let i=0;i<n;i++){const yy=y-h/2+h*(start+i*.13),x1=x-w/2+w*.18,x2=x+w/2-w*(i==n-1?.4:.18);s+=`<line x1="${x1}" y1="${yy}" x2="${x2}" y2="${yy}" stroke="${col}" stroke-width="${Math.max(1.6,h*.045)}" stroke-linecap="round"/>`}return s};
  const badge=(x,y,t,k=1,c=O)=>`<rect x="${x-13*k}" y="${y-5.5*k}" width="${26*k}" height="${11*k}" rx="${3*k}" fill="${c}"/><text x="${x}" y="${y+2.7*k}" font-size="${7.5*k}" font-weight="800" fill="#fff" text-anchor="middle" font-family="system-ui,sans-serif">${t}</text>`;
  const pdf=(x,y,w=40,h=52)=>page(x,y,w,h,lines(x,y,w,h,3)+badge(x,y+h*.24,'PDF',w/40));
  const txt=(x,y,w=40,h=52,n=4)=>page(x,y,w,h,lines(x,y,w,h,n));
  const img=(x,y,w,h,lab='',grey=0)=>{const c1=grey?'#9aa7ad':T,c2=grey?'#c4cbce':O,bg=grey?'#eef1f2':TI;return `<rect x="${x-w/2}" y="${y-h/2}" width="${w}" height="${h}" rx="4" fill="${bg}" stroke="${grey?'#9aa7ad':T}" stroke-width="2"/><circle cx="${x+w*.22}" cy="${y-h*.18}" r="${h*.12}" fill="${c2}"/><path d="M${x-w/2+3} ${y+h/2-3}L${x-w*.12} ${y-h*.08}L${x+w*.08} ${y+h*.18}L${x+w*.24} ${y+h*.04}L${x+w/2-3} ${y+h/2-3}z" fill="${c1}"/>${lab?badge(x,y+h/2+8,lab,.85):''}`};
  const mini=(x,y,lab='',w=20,h=26)=>page(x,y,w,h,lab?`<text x="${x}" y="${y+5}" font-size="11" font-weight="800" fill="${TD}" text-anchor="middle" font-family="system-ui,sans-serif">${lab}</text>`:lines(x,y,w,h,3));
  const lock=(x,y)=>`<rect x="${x-9}" y="${y}" width="18" height="14" rx="3" fill="${O}"/><circle cx="${x}" cy="${y+6}" r="2" fill="#fff"/>`;
  const shackle=(x,y)=>`<path d="M${x-5.5} ${y}v-5a5.5 5.5 0 0 1 11 0v5" fill="none" stroke="${O}" stroke-width="3"/>`;
  const toImg=f=>g(K('ob','--dx:-21px;--s:.62'),pdf(0,0,36,46))+g(K('ic','--dx:-16px;--s:.3;--o:0'),img(19,-4,28,22,f));
  const fromImg=f=>g(K('ob','--dx:-21px;--s:.62'),img(0,-4,34,26,f))+g(K('ic','--dx:-16px;--s:.3;--o:0'),pdf(18,0,28,36));
  const corners=[[-1,-1],[1,-1],[-1,1],[1,1]];
  const S = {
    merge:()=>g(K('ob','--dx:20px;--s:.5;--o:0'),g(K('ia','--dx:-34px;--r:-14deg;--o:0'),pdf(-20,0,28,36)))+g(K('ob','--dx:-20px;--s:.5;--o:0'),g(K('ia','--dx:34px;--r:14deg;--o:0'),pdf(20,0,28,36)))+g(K('ic','--s:0;--o:0'),pdf(0,0,40,52)),
    split:()=>g(K('ob','--dx:-11px;--r:-7deg'),`<path d="M-20 -26h20v52h-20z" fill="#fff" stroke="${T}" stroke-width="2"/>`+lines(-10,0,20,52,3))+g(K('ob','--dx:11px;--r:7deg'),`<path d="M0 -26h8.8l11.2 11.2v40.8h-20z" fill="#fff" stroke="${T}" stroke-width="2" stroke-linejoin="round"/><path d="M8.8 -26v11.2h11.2" fill="${TI}" stroke="${T}" stroke-width="2"/>`+lines(10,0,20,52,3))+g(K('ia','--sy:0;--o:0','T'),`<line x1="0" y1="-33" x2="0" y2="33" stroke="${O}" stroke-width="2.5" stroke-dasharray="4 3"/>`),
    organize:()=>g(K('ib','--dx:48px;--dy:-10px'),mini(-24,0,'1'))+mini(0,0,'2')+g(K('ib','--dx:-48px;--dy:10px'),mini(24,0,'3')),
    rotate:()=>g(K('ib','--r:-90deg'),txt(0,0,40,52))+g(K('ia','--o:0;--r:-40deg'),`<path d="M-31 -24A40 40 0 0 1 24 -31" fill="none" stroke="${O}" stroke-width="3" stroke-linecap="round"/><path d="M17 -37l7 6-8 5" fill="none" stroke="${O}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`),
    delete:()=>g(K('ic','--dx:-12px'),mini(-12,0))+g(K('ic','--dx:12px'),mini(12,0))+g(K('ob','--dy:34px;--r:25deg;--o:0'),mini(0,0)+`<path class="k da d" pathLength="1" d="M-6 -6l12 12M6 -6l-12 12" stroke="${R}" stroke-width="3" stroke-linecap="round" fill="none"/>`),
    blank:()=>g(K('ib','--dx:13px'),mini(-27,0,'',22,30))+g(K('ib','--dx:-13px'),mini(27,0,'',22,30))+g(K('ic','--s:0;--o:0'),page(0,0,24,32,`<path d="M0 -5v10M-5 0h10" stroke="${O}" stroke-width="3" stroke-linecap="round"/>`,1)),
    compress:()=>g(K('ib','--s:1.45'),pdf(0,0,36,46))+corners.map(([a,b])=>g(K('ib',`--dx:${a*9}px;--dy:${b*9}px;--o:0`),`<path d="M${a*24} ${b*29}h${-a*8}M${a*24} ${b*29}v${-b*8}" stroke="${O}" stroke-width="3" stroke-linecap="round"/>`)).join(''),
    resize:()=>`<rect x="-20" y="-26" width="40" height="52" fill="none" stroke="${G}" stroke-width="1.5" stroke-dasharray="3 3"/>`+g(K('ib','--s:.6','LT'),txt(0,0,40,52))+g(K('ib','--dx:-16px;--dy:-21px'),`<rect x="16" y="22" width="8" height="8" rx="2" fill="${O}"/>`),
    crop:()=>txt(0,0,40,52,4)+g(K('ic','--o:0'),`<path d="M-20 -26h40v52h-40zM-13 -17v34h26v-34z" fill="rgba(16,43,61,.45)" fill-rule="evenodd"/>`)+corners.map(([a,b])=>g(K('ib',`--dx:${a*8}px;--dy:${b*10}px;--o:0`),`<path d="M${a*13} ${b*10}V${b*17}H${a*6}" fill="none" stroke="${O}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`)).join(''),
    ocr:()=>page(0,0,40,52,[-10,-3,4,11].map(y=>`<path d="M-12 ${y}q3 -3 6 0t6 0t6 0t6 0" fill="none" stroke="#b6c4ca" stroke-width="1.8"/>`).join(''))+g(K('ic','--o:0'),`<rect x="-17" y="-16" width="34" height="32" fill="#fff"/>`+[-10,-3,4,11].map((y,i)=>`<line x1="-12" y1="${y}" x2="${i==3?4:12}" y2="${y}" stroke="${T}" stroke-width="2.4" stroke-linecap="round"/>`).join(''))+g(K('ib','--dy:-46px'),`<rect x="-22" y="18" width="44" height="4" rx="2" fill="${O}"/>`),
    grayscale:()=>img(0,0,46,38)+g(K('ib','--sx:0','L'),img(0,0,46,38,'',1)),
    perSheet:()=>`<rect x="-20" y="-26" width="40" height="52" rx="2" fill="#fff" stroke="${T}" stroke-width="2"/>`+[[-8,-12,'ia',-34,-24,-20],[8,-12,'ia',34,-24,20],[-8,12,'ib',-34,24,20],[8,12,'ib',34,24,-20]].map(([x,y,a,dx,dy,r])=>g(K(a,`--dx:${dx}px;--dy:${dy}px;--r:${r}deg;--o:0`),`<rect x="${x-7}" y="${y-9}" width="14" height="18" rx="1.5" fill="${TI}" stroke="${T}" stroke-width="1.5"/>`+`<path d="M${x-4} ${y-4}h8M${x-4} ${y}h8M${x-4} ${y+4}h5" stroke="${T}" stroke-width="1.3"/>`)).join(''),
    booklet:()=>`<path d="M-22 -18h22v36h-22z" fill="#fff" stroke="${T}" stroke-width="2"/>`+lines(-11,0,22,36,3)+g(K('ob','--sx:-1','L'),`<path d="M0 -18h22v36h-22z" fill="${TI}" stroke="${T}" stroke-width="2"/>`+lines(11,0,22,36,3,T))+`<line x1="0" y1="-20" x2="0" y2="20" stroke="${O}" stroke-width="2.5"/>`,
    toJpg:()=>toImg('JPG'),toPng:()=>toImg('PNG'),toWebp:()=>toImg('WEBP'),
    toWord:()=>g(K('ob','--dx:-21px;--s:.62'),pdf(0,0,36,46))+g(K('ic','--dx:-16px;--s:.3;--o:0'),page(18,0,30,38,lines(18,0,30,38,3,T)+badge(18,9,'DOC',.85))),
    toPpt:()=>g(K('ob','--dx:-21px;--s:.62'),pdf(0,0,36,46))+g(K('ic','--dx:-16px;--s:.3;--o:0'),`<rect x="2" y="-15" width="34" height="25" rx="3" fill="#fff" stroke="${T}" stroke-width="2"/><path d="M8 -8h14M8 -2h20" stroke="${T}" stroke-width="2"/>`+badge(18.5,15,'PPT',.85)),
    toExcel:()=>g(K('ob','--dx:-21px;--s:.62'),pdf(0,0,36,46))+g(K('ic','--dx:-16px;--s:.3;--o:0'),`<rect x="3" y="-18" width="31" height="30" rx="3" fill="#fff" stroke="${T}" stroke-width="2"/><path d="M3 -9h31M3 -2h31M3 5h31M13.5 -18v30M24 -18v30" stroke="${T}" stroke-width="1.5"/>`+badge(18.5,15,'XLS',.85)),
    wordTo:()=>g(K('ob','--dx:-21px;--s:.62'),page(0,-2,36,46,lines(0,-6,36,40,4,T)+badge(0,19,'DOC',1)))+g(K('ic','--dx:-16px;--s:.3;--o:0'),pdf(18,0,28,36)),
    pptTo:()=>g(K('ob','--dx:-21px;--s:.62'),`<rect x="-22" y="-20" width="44" height="32" rx="4" fill="#fff" stroke="${T}" stroke-width="2.4"/><path d="M-14 -11h18M-14 -3h28" stroke="${T}" stroke-width="2.2"/>`+badge(0,15,'PPT',1))+g(K('ic','--dx:-16px;--s:.3;--o:0'),pdf(18,0,28,36)),
    excelTo:()=>g(K('ob','--dx:-21px;--s:.62'),`<rect x="-21" y="-22" width="42" height="40" rx="4" fill="#fff" stroke="${T}" stroke-width="2.4"/><path d="M-21 -12h42M-21 -2h42M-21 8h42M-7 -22v40M7 -22v40" stroke="${T}" stroke-width="1.8"/>`+badge(0,21,'XLS',1))+g(K('ic','--dx:-16px;--s:.3;--o:0'),pdf(18,0,28,36)),
    toText:()=>g(K('ob','--dx:-21px;--s:.62'),pdf(0,0,36,46))+g(K('ic','--dx:-16px;--o:0'),`<text x="19" y="-6" font-size="17" font-weight="800" fill="${TD}" text-anchor="middle" font-family="system-ui,sans-serif">Aa</text><path d="M8 4h22M8 11h22M8 18h14" stroke="${T}" stroke-width="2.2" stroke-linecap="round"/>`+`<rect ${K('bl')} x="24" y="14" width="2" height="8" fill="${O}"/>`),
    imgsTo:()=>[[-24,-15,-14],[-26,2,6],[-22,19,-8]].map(([x,y,r])=>g(K('ob',`--dx:${-x}px;--dy:${-y}px;--s:.4;--o:0`),g(K('ia',`--dx:-18px;--r:${r}deg;--o:0`),img(x,y,20,15)))).join('')+g(K('ic','--s:0;--o:0'),pdf(4,0,40,52)),
    jpgTo:()=>fromImg('JPG'),pngTo:()=>fromImg('PNG'),webpTo:()=>fromImg('WEBP'),
    // Text to PDF: mirror of PDF to Text (approved).
    textTo:()=>{const block=`<text x="0" y="-6" font-size="17" font-weight="800" fill="${TD}" text-anchor="middle" font-family="system-ui,sans-serif">Aa</text><path d="M-11 4h22M-11 11h22M-11 18h14" stroke="${T}" stroke-width="2.2" stroke-linecap="round"/><rect ${K('bl')} x="5" y="14" width="2" height="8" fill="${O}"/>`;return g(K('ob','--dx:-21px;--s:.62'),block)+g(K('ic','--dx:-16px;--s:.3;--o:0'),pdf(18,0,28,36))},
    // Edit PDF: option E "All three" (approved).
    edit:()=>{const ln=(y,x2=12.8)=>`<line x1="-12.8" y1="${y}" x2="${x2}" y2="${y}" stroke="${G}" stroke-width="2.3" stroke-linecap="round"/>`;return page(0,0,40,52,ln(-10,12.8)+ln(16.6,4.8))+g(K('oa','--o:0'),ln(-4)+g(K('ia','--sx:0','L'),`<rect x="-14.5" y="-8" width="29" height="8" rx="1.5" fill="${O}" opacity=".35"/>`))+`<line class="k da d" pathLength="1" x1="-12.8" y1="-4" x2="6" y2="-4" stroke="${TD}" stroke-width="2.6" stroke-linecap="round"/>`+g(K('ib','--dy:-30px;--s:1.3;--o:0'),img(-4,7,18,11))+`<ellipse class="k dc d" pathLength="1" cx="-4" cy="16.6" rx="14" ry="5" fill="none" stroke="${O}" stroke-width="2"/>`},
    sign:()=>txt(0,0,40,52,2)+`<line x1="-14" y1="17" x2="14" y2="17" stroke="${G}" stroke-width="1.6"/><path class="k db d" pathLength="1" d="M-14 13c4 -12 7 -11 5 -2s4 4 6 -7s3 9 7 0s4 5 8 -2" fill="none" stroke="${TD}" stroke-width="2.2" stroke-linecap="round"/>`+g(K('ic','--s:0;--o:0'),`<circle cx="15" cy="-2" r="6" fill="${O}"/><path d="M12.4 -2l1.8 1.9 3.4-3.6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>`),
    forms:()=>page(0,0,40,52,[-12,0,12].map((y,i)=>`<rect x="-14" y="${y-4}" width="8" height="8" rx="1.5" fill="none" stroke="${T}" stroke-width="1.6"/><line x1="-2" y1="${y}" x2="13" y2="${y}" stroke="${G}" stroke-width="2"/><path class="k ${['da','db','dc'][i]} d" pathLength="1" d="M-12.5 ${y}l2 2.2 4-4.6" fill="none" stroke="${O}" stroke-width="2.2" stroke-linecap="round"/>`).join('')),
    flatten:()=>g(K('ib','--dx:7px;--dy:-14px'),`<rect x="-18" y="-24" width="36" height="48" rx="2" fill="rgba(255,145,0,.18)" stroke="${O}" stroke-width="1.6"/>`)+g(K('ib','--dx:3.5px;--dy:-7px'),`<rect x="-18" y="-24" width="36" height="48" rx="2" fill="rgba(10,151,159,.15)" stroke="${T}" stroke-width="1.6"/>`)+txt(0,0,36,48,3),
    numbers:()=>[-24,0,24].map((x,i)=>mini(x,-4,'',20,26)+g(K(['ia','ib','ic'][i],'--s:0;--o:0'),`<circle cx="${x}" cy="14" r="5.5" fill="${O}"/><text x="${x}" y="16.6" font-size="7.5" font-weight="800" fill="#fff" text-anchor="middle" font-family="system-ui,sans-serif">${i+1}</text>`)).join(''),
    watermark:()=>txt(0,0,40,52,4)+g(K('ib','--s:1.8;--o:0'),`<text transform="rotate(-38)" x="0" y="3" font-size="10" font-weight="800" fill="${O}" opacity=".5" text-anchor="middle" font-family="system-ui,sans-serif">QdotPDF</text>`),
    compare:()=>txt(-14,0,24,32,3)+txt(14,0,24,32,3)+g(K('ic','--s:0;--o:0'),`<rect x="-21" y="-7" width="14" height="6" rx="1.5" fill="none" stroke="${O}" stroke-width="1.8"/><rect x="7" y="-7" width="14" height="6" rx="1.5" fill="none" stroke="${O}" stroke-width="1.8"/>`)+g(K('ib','--dx:-58px;--o:.3'),`<line x1="29" y1="-22" x2="29" y2="22" stroke="${T}" stroke-width="2.5" stroke-linecap="round"/>`),
    protect:()=>txt(0,2,36,46,4)+g(K('ib','--dy:-30px;--o:0'),lock(0,4)+g(K('ic','--dy:-5px'),shackle(0,4))),
    unlock:()=>txt(0,2,36,46,4)+g(K('oc','--dy:26px;--o:0'),lock(0,4)+g(K('ob','--dy:-6px'),shackle(0,4))),
    redact:()=>txt(0,0,40,52,4)+g(K('ib','--sx:0','L'),`<rect x="-14" y="-5.5" width="28" height="5" fill="#102b3d"/>`)+g(K('ic','--sx:0','L'),`<rect x="-14" y="1.3" width="22" height="5" fill="#102b3d"/>`),
    meta:()=>txt(-10,0,30,40,3)+g(K('ib','--dx:-16px;--o:0'),`<path d="M6 -14h20a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3h-20l-6-12.5z" fill="#fff" stroke="${O}" stroke-width="2" stroke-linejoin="round"/><circle cx="7" cy="-1.5" r="2" fill="${O}"/><path class="k dc d" pathLength="1" d="M12 -8h12M12 -2h12M12 4h8" stroke="${T}" stroke-width="2" stroke-linecap="round"/>`),
    // Extract Pages: option C "Pick from a grid" (approved).
    extract:()=>{const chk=(x,y,a='ia')=>g(K(a,'--s:0;--o:0'),`<circle cx="${x}" cy="${y}" r="5" fill="${O}" stroke="#fff" stroke-width="1.5"/><path d="M${x-2.3} ${y}l1.6 1.7 3-3.2" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
      const pm=(x,y,n,w=20,h=26)=>page(x,y,w,h,`<text x="${x}" y="${y+h*.2}" font-size="${h*.4}" font-weight="800" fill="${TD}" text-anchor="middle" font-family="system-ui,sans-serif">${n}</text>`);
      return [[-11,-14,'1',0],[11,-14,'2',1],[-11,14,'3',1],[11,14,'4',0]].map(([x,y,n,p])=>p?g(K('oc',`--dx:${-x}px;--dy:${-y}px;--s:.4;--o:0`),pm(x,y,n,18,24)+`<rect x="${x-10.5}" y="${y-13.5}" width="21" height="27" rx="2" fill="none" stroke="${O}" stroke-width="2"/>`+chk(x+8,y-11)):g(K('ob','--o:.2'),g(K('oc','--o:0'),pm(x,y,n,18,24)))).join('')+g(K('ic','--s:0;--o:0'),pdf(0,0,36,46))}
  };
  if (!S[ID]) return;

  const QP = 'M231.7 279.1C230.8 278.9 229.6 278.5 229.0 278.2C227.5 277.5 223.6 273.5 220.1 269.1C216.0 263.9 215.3 262.4 216.6 260.8C217.4 259.9 218.5 259.4 222.1 258.5C227.1 257.2 229.4 256.3 233.9 253.8C243.5 248.3 250.2 241.3 255.5 231.0C257.3 227.5 258.5 226.6 260.1 227.4C261.3 227.9 263.0 229.7 264.7 232.0C265.5 233.0 266.7 234.6 267.5 235.5C270.7 239.2 271.7 240.9 272.4 244.2C272.8 246.0 272.8 246.3 272.4 248.3C271.2 254.0 267.7 259.7 261.7 265.8C257.7 269.8 253.6 272.8 248.1 275.7C246.9 276.3 245.7 276.9 245.3 277.0C244.9 277.1 243.7 277.6 242.6 278.0C239.1 279.4 235.0 279.8 231.7 279.1ZM133.4 262.0C131.4 261.9 128.6 261.6 127.1 261.4C125.6 261.2 122.9 260.8 121.1 260.5C119.3 260.2 117.0 259.8 115.9 259.5C114.8 259.2 112.6 258.7 111.1 258.4C107.0 257.4 97.1 254.0 93.1 252.2C91.2 251.4 89.2 250.5 88.8 250.3C87.2 249.7 81.4 246.7 81.0 246.4C80.6 246.1 80.2 245.9 77.8 244.6C76.1 243.7 73.1 241.8 71.1 240.5C70.6 240.2 68.7 238.8 67.0 237.4C65.2 236.0 63.2 234.5 62.5 234.0C58.9 231.4 54.0 226.8 47.1 219.4C43.3 215.5 38.6 209.3 35.2 203.8C33.6 201.3 29.3 193.8 28.4 192.0C24.5 183.7 23.9 182.3 21.5 174.9C19.6 168.7 19.4 168.2 18.5 164.4C18.1 162.6 17.6 160.7 17.5 160.2C17.1 158.9 16.1 151.0 15.6 146.4C15.3 143.3 15.2 140.0 15.2 134.4C15.2 127.7 15.3 125.9 15.9 121.5C16.8 114.0 17.2 111.4 17.9 108.8C19.7 101.4 20.8 97.4 21.5 95.4C22.2 93.3 22.6 92.2 24.0 88.6C25.9 83.6 29.1 77.0 30.9 74.5C31.3 73.8 32.3 72.2 33.0 70.7C34.5 67.8 36.0 65.3 39.0 61.2C47.6 49.4 57.9 39.2 69.5 31.1C72.6 28.9 74.9 27.5 76.6 26.5C77.6 25.9 78.6 25.3 78.9 25.2C81.0 23.8 82.3 23.1 85.3 21.7C87.2 20.8 88.8 20.0 88.9 20.0C89.0 20.0 89.4 19.8 89.8 19.6C90.3 19.4 91.5 18.9 92.5 18.5C93.5 18.1 94.7 17.6 95.1 17.4C96.9 16.6 98.0 16.2 100.4 15.4C101.8 14.9 103.7 14.2 104.6 13.9C106.5 13.2 111.5 11.9 117.4 10.6C121.0 9.8 128.6 8.9 134.4 8.5C141.3 8.0 155.9 8.6 160.0 9.5C160.6 9.6 162.0 9.8 163.1 10.0C164.2 10.1 165.9 10.4 166.9 10.6C167.8 10.9 169.6 11.3 170.9 11.5C175.3 12.5 180.4 14.0 184.7 15.6C188.4 17.0 190.2 17.8 193.2 19.1C194.2 19.6 195.1 20.0 195.1 20.0C195.4 20.0 201.7 23.0 203.2 23.9C204.7 24.8 210.0 28.0 211.9 29.2C217.7 33.0 228.5 41.9 233.1 46.8C238.8 52.8 246.5 62.4 248.8 66.3C249.2 67.1 249.8 68.1 250.1 68.5C252.7 72.9 254.9 76.9 256.2 79.5C258.7 84.6 259.8 87.0 260.1 88.1C260.3 88.6 261.0 90.4 261.5 92.0C265.0 101.9 267.2 111.1 268.0 118.9C268.2 120.5 268.4 122.4 268.5 123.1C269.0 125.5 269.2 134.9 269.0 140.2C268.9 143.1 268.7 145.5 268.6 145.8C268.6 146.0 268.4 147.5 268.3 149.2C267.7 155.3 266.7 161.3 265.0 167.5C264.7 168.5 264.3 169.9 264.1 170.6C263.8 171.9 262.3 176.5 261.5 178.6C259.5 184.0 259.1 184.9 258.0 186.3C256.2 188.5 254.5 188.0 252.5 184.5C252.1 183.7 250.9 182.2 249.9 181.1C248.9 180.0 247.3 178.2 246.3 177.1C244.5 175.1 240.0 171.2 237.1 169.3C235.3 168.1 230.0 165.3 227.6 164.4C223.6 162.8 222.5 160.7 223.6 156.7C225.7 148.7 226.7 139.1 226.2 131.1C226.1 128.8 225.9 125.1 225.8 123.0C225.6 120.1 225.4 118.8 225.0 117.7C223.9 114.6 223.5 113.3 223.1 112.1C222.6 110.5 221.8 108.1 221.4 107.1C221.2 106.7 221.0 106.2 221.0 106.1C221.0 105.9 220.2 103.7 219.6 102.4C218.6 100.0 215.8 94.5 214.5 92.2C212.3 88.6 211.3 87.1 208.0 83.0C201.4 74.7 192.3 66.8 184.2 62.4C183.4 62.0 182.2 61.3 181.6 61.0C179.5 59.8 178.3 59.2 175.6 58.0C171.9 56.4 171.1 56.1 166.9 55.0C165.9 54.7 163.4 54.1 161.2 53.5C159.1 52.9 155.5 52.2 153.1 51.8C149.4 51.3 148.0 51.2 142.1 51.2C136.3 51.2 134.9 51.2 131.8 51.7C129.8 52.0 127.7 52.4 127.2 52.5C126.7 52.6 125.8 52.9 125.2 53.0C122.8 53.5 113.9 55.9 112.5 56.4C110.8 57.0 105.9 59.2 104.8 59.8C101.0 61.8 100.0 62.4 98.8 63.2C98.1 63.6 97.4 64.0 97.4 64.0C97.3 64.0 94.7 65.7 92.5 67.3C84.6 72.8 74.6 83.8 69.9 92.0C69.0 93.4 68.1 95.0 67.8 95.6C67.1 96.9 64.6 102.4 64.0 104.1C63.7 104.8 63.1 106.7 62.5 108.2C61.1 112.1 60.6 113.7 59.8 118.0C58.0 126.7 57.6 132.7 58.0 140.1C58.1 142.5 58.3 144.6 58.4 144.8C58.4 145.0 58.7 146.3 58.9 147.8C59.6 152.8 61.0 158.1 62.8 163.2C64.5 168.0 64.2 167.4 66.4 171.9C67.8 174.8 69.1 177.2 70.9 180.2C72.4 182.7 77.8 189.7 80.7 192.8C84.6 196.9 88.7 200.6 92.2 203.0C92.9 203.5 94.2 204.3 94.9 204.9C97.9 206.9 102.3 209.5 106.9 211.7C111.3 213.9 113.2 214.6 116.8 215.5C119.5 216.2 122.0 216.9 123.7 217.4C124.4 217.6 126.6 218.1 128.6 218.4C132.1 219.1 132.3 219.1 143.6 219.1C153.3 219.1 155.2 219.2 155.6 219.5C157.5 220.9 158.1 221.9 159.0 224.9C160.0 228.1 161.2 230.8 163.8 235.3C165.8 238.6 166.6 239.8 168.6 242.2C171.3 245.5 172.3 246.5 175.2 248.7C179.0 251.5 179.9 252.4 180.3 253.4C180.5 254.1 180.5 254.4 180.1 255.0C179.4 256.4 177.6 257.3 172.8 258.4C171.2 258.7 169.0 259.2 167.9 259.5C165.2 260.1 162.3 260.7 158.9 261.1C157.4 261.3 155.4 261.6 154.5 261.7C152.4 262.1 137.8 262.3 133.4 262.0Z';

  const CSS = `@property --dx{syntax:'<length>';inherits:false;initial-value:0px}@property --dy{syntax:'<length>';inherits:false;initial-value:0px}@property --r{syntax:'<angle>';inherits:false;initial-value:0deg}
@property --s{syntax:'<number>';inherits:false;initial-value:1}@property --sx{syntax:'<number>';inherits:false;initial-value:1}@property --sy{syntax:'<number>';inherits:false;initial-value:1}@property --o{syntax:'<number>';inherits:false;initial-value:1}
.qm-drop{display:block;overflow:visible}
.qm-drop.qm-compare-mark{width:96px;height:96px;margin:4px auto 14px}@media(max-width:600px){.qm-drop.qm-compare-mark{width:76px;height:76px}}
.qm-drop .qt{fill:#0a979f}:root[data-theme='dark'] .qm-drop .qt{fill:#22b8bf}
.qm-drop .qdot{fill:#ff9100;stroke:var(--qm-bg,#fff);stroke-width:9;paint-order:stroke}
.qm-drop .k{transform-box:fill-box;transform-origin:center;animation-duration:5s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.3,.7,.25,1)}
.qm-drop .L{transform-origin:left center}.qm-drop .LT{transform-origin:left top}.qm-drop .T{transform-origin:center top}
.qm-drop .d{stroke-dasharray:1}
.qm-drop .ia{animation-name:qm-ia}.qm-drop .ib{animation-name:qm-ib}.qm-drop .ic{animation-name:qm-ic}.qm-drop .oa{animation-name:qm-oa}.qm-drop .ob{animation-name:qm-ob}.qm-drop .oc{animation-name:qm-oc}
.qm-drop .da{animation-name:qm-da}.qm-drop .db{animation-name:qm-db}.qm-drop .dc{animation-name:qm-dc}.qm-drop .cyc{animation-name:qm-cyc}.qm-drop .dp{animation-name:qm-dp}.qm-drop .bl{animation-name:qm-bl;animation-timing-function:steps(1)}
@keyframes qm-ia{0%,6%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(calc(var(--s)*var(--sx)),calc(var(--s)*var(--sy)));opacity:var(--o)}26%,100%{transform:none;opacity:1}}
@keyframes qm-ib{0%,32%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(calc(var(--s)*var(--sx)),calc(var(--s)*var(--sy)));opacity:var(--o)}52%,100%{transform:none;opacity:1}}
@keyframes qm-ic{0%,58%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(calc(var(--s)*var(--sx)),calc(var(--s)*var(--sy)));opacity:var(--o)}74%,100%{transform:none;opacity:1}}
@keyframes qm-oa{0%,6%{transform:none;opacity:1}26%,100%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(calc(var(--s)*var(--sx)),calc(var(--s)*var(--sy)));opacity:var(--o)}}
@keyframes qm-ob{0%,32%{transform:none;opacity:1}52%,100%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(calc(var(--s)*var(--sx)),calc(var(--s)*var(--sy)));opacity:var(--o)}}
@keyframes qm-oc{0%,58%{transform:none;opacity:1}74%,100%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(calc(var(--s)*var(--sx)),calc(var(--s)*var(--sy)));opacity:var(--o)}}
@keyframes qm-da{0%,6%{stroke-dashoffset:1}26%,100%{stroke-dashoffset:0}}
@keyframes qm-db{0%,32%{stroke-dashoffset:1}52%,100%{stroke-dashoffset:0}}
@keyframes qm-dc{0%,58%{stroke-dashoffset:1}74%,100%{stroke-dashoffset:0}}
@keyframes qm-cyc{0%{opacity:0}3%,93%{opacity:1}100%{opacity:0}}
@keyframes qm-dp{0%,76%{transform:none}82%{transform:scale(1.22)}88%,100%{transform:none}}
.qm-drop .tk{fill:none;stroke:#fff;stroke-width:6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:qm-tk 5s infinite}
@keyframes qm-tk{0%,78%{stroke-dashoffset:1;opacity:1}86%,93%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes qm-bl{0%,50%{opacity:1}25%,75%{opacity:0}}`;

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let svg = null, drop = null, timer = 0;

  const rest = () => {
    clearTimeout(timer);
    if (!svg || !svg.getAnimations) return;
    svg.getAnimations({ subtree: true }).forEach((a) => { try { a.currentTime = REST; a.pause(); } catch (e) {} });
  };
  const play = (cycles) => {
    if (!svg || !svg.getAnimations) return;
    if (reduce.matches) { rest(); return; }
    clearTimeout(timer);
    svg.getAnimations({ subtree: true }).forEach((a) => { try { a.currentTime = 0; a.play(); } catch (e) {} });
    timer = setTimeout(rest, (cycles - 1) * CYCLE + REST);
  };
  const background = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor;
      if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
    }
    return getComputedStyle(document.body).backgroundColor || '#fff';
  };

  const mount = () => {
    if (svg) return true;
    let mark = document.querySelector('#drop > img.tool-drop-mark, #drop > img.merge-drop-mark');
    if (mark) drop = mark.closest('#drop');
    else if (ID === 'compare') {
      // Compare PDFs has two pickers and no single drop box: the Q sits above them.
      const src = document.querySelector('.compare-sources');
      if (!src) return false;
      mark = document.createElement('span');
      mark.className = 'qm-compare-mark';
      src.before(mark);
      drop = src;
    } else return false;
    if (!document.getElementById('qm-style')) {
      const st = document.createElement('style');
      st.id = 'qm-style';
      st.textContent = CSS;
      document.head.append(st);
    }
    const holder = document.createElement('div');
    holder.innerHTML = `<svg class="${mark.className} qm-drop" viewBox="0 0 288 288" aria-hidden="true" focusable="false"><path class="qt" d="${QP}"/><g transform="translate(142 135) scale(1.85)"><g class="k cyc">${S[ID]()}</g></g><circle class="qdot k dp" cx="209.05" cy="210.66" r="32.4"/><path class="tk" pathLength="1" d="M196 211l9 9 17-18"/></svg>`;
    svg = holder.firstElementChild;
    mark.replaceWith(svg);
    const setBg = () => svg.style.setProperty('--qm-bg', background(drop));
    setBg();
    new MutationObserver(setBg).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    play(2);
    let last = 0;
    const again = () => { const now = Date.now(); if (now - last < 1200) return; last = now; play(1); };
    drop.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') again(); });
    drop.addEventListener('dragenter', again);
    reduce.addEventListener?.('change', () => { if (reduce.matches) rest(); });
    return true;
  };

  const start = () => {
    if (mount()) return;
    // The drop mark is added by another script on most pages; wait for it briefly.
    const mo = new MutationObserver(() => { if (mount()) mo.disconnect(); });
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => mo.disconnect(), 8000);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
