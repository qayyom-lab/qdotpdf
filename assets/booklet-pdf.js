import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
import { startPrintTool, fileStem } from './booklet-pdf-job.js?v=stage-1-56';

const mm = 72/25.4, edge = 8*mm, gap = 3*mm;
const papers = {a4:[841.89,595.28],a3:[1190.55,841.89],letter:[792,612]};
const paddedCount = job => Math.ceil(job.doc.getPageCount()/4)*4;
const sheetCount = job => paddedCount(job)/4;
/** The pages of the booklet in reading order; 0 is a blank page. Blank pages fill up to 4, 8, 12… pages. */
function readingOrder(job,setup) {
  const count=job.doc.getPageCount(),pages=Array.from({length:count},(_,i)=>i+1),blank=Array(paddedCount(job)-count).fill(0);
  return setup.blanks==='before'&&count>1 ? [...pages.slice(0,-1),...blank,count] : [...pages,...blank];
}
/** The two pages on one side of a sheet, left and right. Side 1 is the front of sheet 1, side 2 its back, and so on. */
function sequence(job,setup,side) {
  const order=readingOrder(job,setup),total=order.length,first=Math.floor((side-1)/2)*2;
  const pages=side%2 ? [order[total-first-1],order[first]] : [order[first+1],order[total-first-2]];
  return setup.binding==='rtl'?pages.reverse():pages;
}
/** Which side stands on every page of the new PDF. A printer that prints one side at a time gets all fronts, then all backs. */
function sideOrder(job,setup) {
  const sides=Array.from({length:sheetCount(job)*2},(_,i)=>i+1);
  return setup.printer==='single' ? [...sides.filter(n=>n%2),...sides.filter(n=>n%2===0)] : sides;
}
function settings(setup) {
  if(!papers[setup.paper]||!['ltr','rtl'].includes(setup.binding))throw Error('Select a valid paper size and binding.');
  const [width,height]=papers[setup.paper];
  return {width,height,cellWidth:(width-edge*2-gap)/2,cellHeight:height-edge*2};
}
function fit(layout,slot,w,h) {
  const scale=Math.min(layout.cellWidth/w,layout.cellHeight/h);
  return {scale,x:edge+slot*(layout.cellWidth+gap)+(layout.cellWidth-w*scale)/2,y:edge+(layout.cellHeight-h*scale)/2};
}
function visibleBox(page) {
  const media=page.getMediaBox(),crop=page.getCropBox();
  let left=Math.max(media.x,crop.x),bottom=Math.max(media.y,crop.y),right=Math.min(media.x+media.width,crop.x+crop.width),top=Math.min(media.y+media.height,crop.y+crop.height);
  if(!(right>left&&top>bottom)){left=media.x;bottom=media.y;right=media.x+media.width;top=media.y+media.height;}
  if(!(right>left&&top>bottom))throw Error('A page has invalid dimensions.');
  return {left,bottom,right,top};
}
async function build(job,setup,progress) {
  const stage = beginStageProgress('Preparing the booklet…', { cancelAction: () => {} });
  const dims=settings(setup),pages=job.doc.getPages(),sides=sideOrder(job,setup),total=sides.length;
  try {
  const out=await PDFLib.PDFDocument.create();
  for(const [i,side] of sides.entries()){
    const label='Preparing side '+(i+1)+' of '+total+'…';
    stage.set(label,i,total); progress(label);
    await stageYield();checkStageCancel(stage);
    const output=out.addPage([dims.width,dims.height]);
    for(const [slot,n] of sequence(job,setup,side).entries()){
      if(!n)continue;
      const page=pages[n-1],box=visibleBox(page),w=box.right-box.left,h=box.top-box.bottom;
      const angle=((page.getRotation().angle%360)+360)%360;
      if(![0,90,180,270].includes(angle))throw Error('Source page '+n+' uses an unsupported rotation.');
      const swap=angle===90||angle===270,frame=fit(dims,slot,swap?h:w,swap?w:h);
      const width=w*frame.scale,height=h*frame.scale;
      const contents=page.node.Contents();
      if(contents&&(!(contents instanceof PDFLib.PDFArray)||contents.size())){
        const embedded=await out.embedPage(page,box);
        const x=frame.x+(angle===180?width:angle===270?height:0),y=frame.y+(angle===90?width:angle===180?height:0);
        output.drawPage(embedded,{x,y,width,height,rotate:PDFLib.degrees(-angle)});
      }
    }
  }
  stage.set('Writing the booklet PDF…');
  await stageYield();checkStageCancel(stage);
  // Printer windows that read these settings start with the right ones.
  const wishes=out.catalog.getOrCreateViewerPreferences();
  wishes.setPrintScaling(PDFLib.PrintScaling.None);
  wishes.setDuplex(setup.printer==='single'?PDFLib.Duplex.Simplex:PDFLib.Duplex.DuplexFlipShortEdge);
  const bytes=await out.save();checkStageCancel(stage);
  return {bytes,sides:total,single:setup.printer==='single',blank:paddedCount(job)-pages.length};
  } finally { stage.end(); }
}

/* ---------- The page on the right: the folded booklet, or the sheets that come out of the printer ---------- */
const $=id=>document.getElementById(id);
const form=$('print-form'),panel=document.querySelector('.bk-view'),stage=$('bk-stage'),strip=$('bk-strip');
const sides=[$('bk-front'),$('bk-back')].map(box=>({box,name:box.querySelector('.bk-name'),paper:box.querySelector('.bk-paper'),
  canvas:box.querySelector('canvas'),tags:box.querySelectorAll('.bk-tag')}));
const choices={'bk-paper':'paper','bk-binding':'binding','bk-blanks':'blanks','bk-printer':'printer'};
const paperNames={a4:'A4',a3:'A3',letter:'US Letter'};
const setupNow=()=>Object.fromEntries(Object.values(choices).map(name=>[name,form.elements[name].value]));
const plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many);
const pageRange=(from,to)=>from===to?'page '+from:'pages '+from+' to '+to;
const nameOf=n=>n?'Page '+n:'Blank';
let mode='read',open=null; // the PDF on show, with its small pages, the list below and what is drawn large

/** The open booklet: the cover alone, then two pages at a time, then the back alone. `null` means there is no paper on that half. */
function spread(job,setup,index) {
  const order=readingOrder(job,setup),last=order.length/2+1;
  const pages=index===1?[null,order[0]]:index===last?[order.at(-1),null]:[order[index*2-3],order[index*2-2]];
  const read=pages.filter(Number);
  const [short,label]=index===1?['Cover','Cover']:index===last?['Back',read.length?'Back cover':'Back, blank']
    :read.length===2?[read.join(' and '),'Pages '+read.join(' and ')]:read.length?[read[0]+', blank','Page '+read[0]+' and a blank page']:['Blank','2 blank pages'];
  return {pages:setup.binding==='rtl'?pages.reverse():pages,short,label};
}
const countViews=job=>mode==='read'?paddedCount(job)/2+1:sheetCount(job);

async function drawPage(job,n,width,height) {
  const page=await job.pdf.getPage(n),base=page.getViewport({scale:1});
  const viewport=page.getViewport({scale:Math.min(width/base.width,height/base.height)});
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
  await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'#fff',annotationMode:0}).promise;
  return canvas;
}
/** One side of a sheet, or two open pages, drawn as they will be printed. */
async function drawSide(job,setup,pages,width,current) {
  const dims=settings(setup),px=width/dims.width;
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width));canvas.height=Math.max(1,Math.round(dims.height*px));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  for(const [slot,n] of pages.entries()){
    if(!n)continue;
    const piece=await drawPage(job,n,dims.cellWidth*px,dims.cellHeight*px);
    if(!current())return null;
    const x=(edge+slot*(dims.cellWidth+gap))*px+(dims.cellWidth*px-piece.width)/2;
    ctx.drawImage(piece,x,(edge+dims.cellHeight/2)*px-piece.height/2);
    piece.width=piece.height=0;
  }
  return canvas;
}
function words(index=1) {
  const setup=setupNow();
  for(const [group,name] of Object.entries(choices))for(const radio of form.querySelectorAll('[name='+group+']')){
    radio.checked=radio.value===setup[name];radio.closest('label').classList.toggle('on',radio.checked);
  }
  const single=setup.printer==='single',job=open?.job;
  const pages=job?job.doc.getPageCount():0,sheets=job?sheetCount(job):0,blank=job?paddedCount(job)-pages:0;
  const ask=blank>0&&pages>1; // with one page there is no back cover to keep
  $('bk-blank').hidden=!ask;
  form.querySelector('[name=bk-printer]').closest('fieldset').querySelector('.oc-step').textContent=ask?4:3;
  if(!job)return;
  $('bk-blank-title').textContent=blank===1?'1 blank page is needed':blank+' blank pages are needed';
  $('bk-blank-hint').textContent='A booklet needs 4, 8, 12… pages. Yours has '+pages+'.';
  $('bk-summary').textContent=plural(pages,'page')+' → '+plural(sheets,'sheet')+' of '+paperNames[setup.paper]+(single?', one side at a time':', printed on both sides');
  $('bk-sub').textContent=mode==='read'?'This is how your booklet reads after you fold it. Turn the pages to check the order.'
    :'This is what comes out of the printer. The dashed fold line is not printed.';
  panel.dataset.mode=mode;panel.dataset.binding=setup.binding;
  for(const button of panel.querySelectorAll('.bk-switch button'))button.setAttribute('aria-pressed',button.dataset.mode===mode);
  sides[0].name.textContent='Front'+(single?' · page '+index+' of the new PDF':'');
  sides[1].name.textContent='Back'+(single?' · page '+(sheets+index)+' of the new PDF':'');
  const steps=single?[
    ['1. Print the fronts','Print '+pageRange(1,sheets)+', size 100%'],
    ['2. Print the backs','Put the paper back turned over, sheet 1 first, and print '+pageRange(sheets+1,sheets*2)],
    ['3. Fold','Keep the sheets in order, fold at the center and staple the fold']
  ]:[
    ['1. Print','Both sides, flip on short edge, size 100%'],
    ['2. Stack','Keep the sheets in the order they come out'],
    ['3. Fold','Fold at the center and staple the fold']
  ];
  [...$('bk-help').children].forEach((item,i)=>{item.querySelector('b').textContent=steps[i][0];item.querySelector('span span').textContent=steps[i][1];});
}
/** The small pages below. They are drawn when they come into view. */
function fillStrip(state,setup) {
  const key=[mode,setup.binding,setup.blanks].join();
  if(state.stripKey===key)return;
  state.stripKey=key;state.watch?.disconnect();
  const {job}=state,total=countViews(job);
  const parts=index=>mode==='read'?[spread(job,setup,index).pages]:[sequence(job,setup,index*2-1),sequence(job,setup,index*2)];
  const paint=async(canvas,index)=>{
    const w=37,h=52,groups=parts(index),px=2;
    const slots=groups.flatMap((pages,g)=>pages.map((n,i)=>({n,x:(g*(w*2+7)+i*w)}))).filter(slot=>slot.n!==null);
    const shift=slots[0].x;
    canvas.width=(slots.at(-1).x-shift+w)*px;canvas.height=h*px;
    canvas.style.aspectRatio=canvas.width+'/'+canvas.height;
    const ctx=canvas.getContext('2d');
    for(const {n,x} of slots){
      const left=(x-shift)*px;
      ctx.fillStyle='#fff';ctx.fillRect(left,0,w*px,h*px);
      if(n){
        try{
          const small=await(state.small[n]??=drawPage(job,n,w*px-4,h*px-4));
          if(open!==state||state.stripKey!==key)return;
          ctx.drawImage(small,left+(w*px-small.width)/2,(h*px-small.height)/2);
        }catch{delete state.small[n];}
      }
      ctx.strokeStyle=n?'#c3d0d6':'#8fa1ab';ctx.setLineDash(n?[]:[5,5]);ctx.lineWidth=2;ctx.strokeRect(left+1,1,w*px-2,h*px-2);
    }
  };
  state.watch=new IntersectionObserver(items=>{
    for(const item of items)if(item.isIntersecting){state.watch.unobserve(item.target);void paint(item.target.querySelector('canvas'),Number(item.target.dataset.index));}
  },{rootMargin:'200px'});
  strip.replaceChildren(...Array.from({length:total},(_,i)=>{
    const index=i+1,button=document.createElement('button'),box=document.createElement('span'),canvas=document.createElement('canvas'),label=document.createElement('b');
    button.type='button';button.className='bk-item';button.dataset.index=index;box.className='bk-mini';canvas.width=canvas.height=0;
    label.textContent=mode==='read'?spread(job,setup,index).short:'Sheet '+index;
    button.setAttribute('aria-label',mode==='read'?spread(job,setup,index).label:'Sheet '+index);
    box.append(canvas);button.append(box,label);
    if(mode==='sheets'&&total>1){const where=document.createElement('span');where.textContent=index===1?'outside':index===total?'inside':'middle';button.append(where);}
    button.onclick=()=>state.go(index);state.watch.observe(button);
    return button;
  }));
  strip.hidden=total===1;strip.scrollTop=0;
}
async function drawLarge(state,index,setup) {
  const {job}=state,read=mode==='read',dims=settings(setup);
  const shown=read?[spread(job,setup,index).pages]:[sequence(job,setup,index*2-1),sequence(job,setup,index*2)];
  stage.style.setProperty('--shape',dims.width/dims.height);
  const wide=stage.clientWidth,key=[mode,index,setup.paper,setup.binding,setup.blanks,wide].join();
  if(state.drawn===key)return;
  state.drawn=key;
  const turn=++state.turn,current=()=>open===state&&turn===state.turn;
  stage.classList.add('waiting');
  await new Promise(done=>setTimeout(done,40)); // quick clicks through the pages draw only the last one
  if(!current())return;
  try{
    const drawn=[];
    for(const [i,pages] of shown.entries()){
      const canvas=await drawSide(job,setup,pages,Math.min((sides[i].box.clientWidth||wide)*Math.min(devicePixelRatio||1,2),2400),current);
      if(!canvas)return;
      drawn.push(canvas);
    }
    for(const [i,canvas] of drawn.entries()){
      const side=sides[i],pages=shown[i];
      if(pages[0]===null)side.paper.dataset.half='right';else if(pages[1]===null)side.paper.dataset.half='left';else delete side.paper.dataset.half;
      side.canvas.width=canvas.width;side.canvas.height=canvas.height;side.canvas.getContext('2d').drawImage(canvas,0,0);
      side.canvas.setAttribute('aria-label',pages.filter(n=>n!==null).map(nameOf).join(', '));
      canvas.width=canvas.height=0;
      pages.forEach((n,slot)=>{side.tags[slot].hidden=n===null;side.tags[slot].textContent=nameOf(n);side.tags[slot].classList.toggle('blank',n===0);});
    }
    sides[0].canvas.dataset.ready=key;
    stage.classList.remove('waiting');
  }catch(error){
    if(!current())return;
    state.drawn='';stage.classList.remove('waiting');
    $('finish-status').textContent='Preview unavailable. '+error.message;$('finish-status').classList.add('error');
  }
}
const view={
  open(job,go) {
    const state=open={job,go,index:1,turn:0,small:{},drawn:'',stripKey:''};
    mode='read';
    return ()=>{
      if(open!==state)return;
      open=null;state.watch?.disconnect();strip.replaceChildren();
      for(const {canvas} of sides)canvas.width=canvas.height=0;
    };
  },
  show(index,setup) {
    words(index);
    const state=open;if(!state)return;
    state.index=index;
    fillStrip(state,setup);
    let button;
    for(const item of strip.children){if(Number(item.dataset.index)===index){item.setAttribute('aria-current','true');button=item;}else item.removeAttribute('aria-current');}
    if(button){
      const top=button.offsetTop-strip.offsetTop;
      if(top<strip.scrollTop||top+button.offsetHeight>strip.scrollTop+strip.clientHeight)strip.scrollTop=top-6;
    }
    void drawLarge(state,index,setup);
  }
};
// The cards set the lists behind them, which "Reset" and "settings used last time" also use.
form.addEventListener('change',event=>{
  const name=choices[event.target.name];
  if(name)form.elements[name].value=event.target.value;
  words(open?.index);
},true);
/** Changes between booklet and sheets, and stays at the same pages. */
panel.querySelector('.bk-switch').addEventListener('click',event=>{
  const to=event.target.closest('button')?.dataset.mode;
  if(!to||to===mode||!open)return;
  const total=paddedCount(open.job),sheets=total/4;
  let index=open.index; // sheet 1 starts at the cover, sheet 2 at pages 2 and 3
  if(to==='sheets'){const page=Math.max(1,index*2-2);index=Math.ceil(Math.min(page,total+1-page)/2);}
  mode=to;
  open.go(Math.max(1,Math.min(to==='sheets'?sheets:total/2+1,index)));
});
$('print-reset').addEventListener('click',()=>{mode='read';});
words();
startPrintTool({
  view,countPreview:countViews,resultLabel:'Side',
  async build(job,setup,progress) {
    const out=await build(job,setup,progress),sheets=out.sides/2,note=$('bk-print-note'),strong=document.createElement('strong');
    strong.textContent=out.single?'Print '+pageRange(1,sheets)+' first: these are the fronts.':'Print on both sides, flip on short edge, at 100%.';
    note.replaceChildren(strong,out.single
      ?' Then put the paper back turned over, sheet 1 first, and print '+pageRange(sheets+1,sheets*2)+' on the backs, at 100%. If the last sheet lies on top, choose “reverse order” for the backs in the printer window. Try one sheet first.'
      :' Turn off any booklet or multiple-pages-per-sheet setting of the printer. Try one sheet first.');
    return out;
  },
  filename:file=>'booklet_'+fileStem(file)+'.pdf',
  countResultLabel:out=>plural(out.sides/2,'sheet')+', '+out.sides+' sides'+(out.single?' · fronts first, then backs':'')+(out.blank?' · '+plural(out.blank,'blank page')+' added':''),
  describe:(job,setup,index,total)=>({label:mode==='read'?spread(job,setup,index).label:'Sheet '+index+' of '+total})
});
