import { startPrintTool, fileStem } from './booklet-pdf-job.js?v=stage-1-56';
import { dropUnreferenced } from './pdf-clean.js';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';
import { recolorer } from './pdf-recolor.js?v=stage-1-56';
import * as pdfjs from './vendor/pdf.min.mjs';
import { OPS, AnnotationMode } from './vendor/pdf.min.mjs';

// Black and white has hard edges instead of soft ones, so its pictures need more dots; at one bit a dot the file stays small.
const tiers = {
  gray:{ 1:{ dpi:120, jpeg:.72, photo:62 }, 2:{ dpi:160, jpeg:.80, photo:80 }, 3:{ dpi:200, jpeg:.87, photo:92 } },
  bw:{ 1:{ dpi:150 }, 2:{ dpi:200 }, 3:{ dpi:300 } }
};
const pixelsOf=canvas=>canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,canvas.width,canvas.height);
/** Any color at all? A pixel without color has three equal parts. */
function hasColor(pixels) {
  for(let k=0;k<pixels.length;k+=4)if(pixels[k]!==pixels[k+1]||pixels[k+1]!==pixels[k+2])return true;
  return false;
}
/** How light every pixel is, 0 to 255 (Rec. 709 weights). */
function lightness(pixels) {
  const light=new Uint8Array(pixels.length/4);
  for(let k=0,i=0;k<pixels.length;k+=4,i++)light[i]=Math.round(.2126*pixels[k]+.7152*pixels[k+1]+.0722*pixels[k+2]);
  return light;
}
/** The new shade for every lightness. Gray: a curve that leaves pure black and pure white alone. Black and white: a limit. */
function shades({tone,dark}) {
  const by=Number(dark)||0,table=new Uint8Array(256);
  const power=2**(by/40),limit=160+by*1.5;
  for(let v=0;v<256;v++)table[v]=tone==='bw'?(v<limit?0:255):Math.round(255*(v/255)**power);
  return table;
}
function paintShades(image,light,table) {
  const pixels=image.data;
  for(let i=0,k=0;i<light.length;i++,k+=4){pixels[k]=pixels[k+1]=pixels[k+2]=table[light[i]];pixels[k+3]=255;}
  return image;
}
async function rasterize(source,viewport,stage) {
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  if(!canvas.width||!canvas.height)throw Error('A source page is too small to render.');
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const render=source.render({canvasContext:ctx,viewport,background:'#fff'});
  const cancel=()=>render.cancel();
  stage?.signal.addEventListener('abort',cancel,{once:true});
  try{await render.promise;checkStageCancel(stage);return canvas;}
  catch(error){canvas.width=canvas.height=0;checkStageCancel(stage);throw error;}
  finally{stage?.signal.removeEventListener('abort',cancel);}
}
function toJpeg(canvas,quality) {
  return new Promise((resolve,reject)=>canvas.toBlob(data=>data?resolve(data):reject(Error('This browser could not encode a grayscale page.')),'image/jpeg',quality));
}
const textOps = new Set([
  'dependency','setLineWidth','setLineCap','setLineJoin','setMiterLimit','setDash','setRenderingIntent','setFlatness',
  'save','restore','transform','constructPath','moveTo','lineTo','curveTo','curveTo2','curveTo3','closePath','rectangle',
  'stroke','closeStroke','fill','eoFill','fillStroke','eoFillStroke','closeFillStroke','closeEOFillStroke','endPath','clip','eoClip',
  'beginText','endText','setCharSpacing','setWordSpacing','setHScale','setLeading','setFont','setTextRenderingMode','setTextRise',
  'moveText','setLeadingMoveText','setTextMatrix','nextLine','showText','showSpacedText','nextLineShowText','nextLineSetSpacingShowText',
  'beginMarkedContent','beginMarkedContentProps','endMarkedContent','markPoint','markPointProps','beginCompat','endCompat',
  'setStrokeGray','setFillGray'
].map(name=>OPS[name]).filter(code=>Number.isInteger(code)));
/** What a page of plain text and lines is made of: 'bw' (only black and white), 'gray', or '' when it has to be looked at. */
function plainState(entries) { // graphics settings that don't change any color
  return entries?.every(([key,value])=>['LW','LC','LJ','ML','D','RI','FL','Font'].includes(key)
    ||(key==='ca'||key==='CA')&&value===1||key==='BM'&&(value==='source-over'||value==='Normal')||key==='SMask'&&!value);
}
function rgbOf(args) {
  if(args?.length===3)return [...args];
  const hex=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(args?.[0]);
  return hex&&hex.slice(1).map(part=>parseInt(part,16));
}
async function plainKind(source,page) {
  const {PDFDict,PDFArray,PDFName}=PDFLib,K=PDFName.of;
  try{
    const annots=page.node.lookup(K('Annots'));
    if(annots){ // links draw nothing on the page
      if(!(annots instanceof PDFArray))return '';
      for(let i=0;i<annots.size();i++)if(annots.lookup(i,PDFDict).get(K('Subtype'))?.toString()!=='/Link')return '';
    }
    const resources=page.node.Resources();
    const objects=resources?.lookup(K('XObject'));
    if(objects&&(!(objects instanceof PDFDict)||objects.entries().length))return '';
    const fonts=resources?.lookup(K('Font'));
    if(fonts&&(!(fonts instanceof PDFDict)||fonts.entries().some(([key])=>{
      const font=fonts.lookup(key);
      return !(font instanceof PDFDict)||!['/Type0','/Type1','/TrueType','/MMType1','/CIDFontType0','/CIDFontType2'].includes(font.get(K('Subtype'))?.toString());
    })))return '';
    const ops=await source.getOperatorList({annotationMode:AnnotationMode.DISABLE});
    let kind='bw';
    for(let i=0;i<ops.fnArray.length;i++){
      const op=ops.fnArray[i],args=ops.argsArray[i];
      if(op===OPS.setStrokeGray||op===OPS.setFillGray)kind='gray';
      else if(op===OPS.setStrokeRGBColor||op===OPS.setFillRGBColor){
        const rgb=rgbOf(args);
        if(!rgb||rgb[0]!==rgb[1]||rgb[1]!==rgb[2])return '';
        if(rgb[0]>68&&rgb[0]<250)kind='gray'; // near-black text counts as black, so it stays real text
      }else if(op===OPS.setGState){if(!plainState(args?.[0]))return '';}
      else if(!textOps.has(op))return '';
    }
    return kind;
  }catch{return '';}
}
const staysAsItIs=(kind,tone)=>kind==='bw'||tone!=='bw'&&kind==='gray';
/** A picture with only black and white dots, one bit each. */
function bitPicture(out,light,table,width,height) {
  const row=Math.ceil(width/8),bits=new Uint8Array(row*height);
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++)if(table[light[i]])bits[y*row+(x>>3)]|=128>>(x&7);
  return out.context.register(out.context.flateStream(bits,{Type:'XObject',Subtype:'Image',Width:width,Height:height,ColorSpace:'DeviceGray',BitsPerComponent:1}));
}
const vendor=new URL('./vendor/',import.meta.url);
const viewing={isEvalSupported:false,cMapPacked:true,cMapUrl:new URL('cmaps/',vendor).href,standardFontDataUrl:new URL('standard_fonts/',vendor).href};
const sizeText=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
/** The page becomes one picture: used when its colors can't be changed one by one. Links stay. */
async function pictureOnPage(out,page,source,{bw,table,dpi,jpeg},stage) {
  const K=PDFLib.PDFName.of,base=source.getViewport({scale:1,rotation:0}),maxPixels=9e6,maxEdge=5200;
  const wanted=dpi/72,scale=Math.min(wanted,Math.sqrt(maxPixels/(base.width*base.height)),maxEdge/Math.max(base.width,base.height));
  const canvas=await rasterize(source,source.getViewport({scale,rotation:0}),stage);
  try{
    const [l,b,r,t]=source.view;
    if(!(r>l&&t>b))throw Error('A page has invalid dimensions.');
    const image=pixelsOf(canvas),light=lightness(image.data),node=page.node;
    let picture;
    if(bw)picture=bitPicture(out,light,table,canvas.width,canvas.height);
    else{
      canvas.getContext('2d').putImageData(paintShades(image,light,table),0,0);
      picture=(await out.embedJpg(new Uint8Array(await(await toJpeg(canvas,jpeg)).arrayBuffer()))).ref;
    }
    node.set(K('Resources'),out.context.obj({XObject:{Page:picture}}));
    node.set(K('Contents'),out.context.register(out.context.flateStream('q '+[r-l,0,0,t-b,l,b].join(' ')+' cm /Page Do Q')));
    node.delete(K('Group'));node.delete(K('Thumb'));
    dropNotes(out,node);
    return scale+1e-6<wanted;
  }finally{canvas.width=canvas.height=0;}
}
/** Comments and form boxes are part of the picture now; the form must not look for boxes that are gone. */
function dropNotes(out,node) {
  const {PDFName,PDFArray,PDFDict,PDFRef}=PDFLib,K=PDFName.of,annots=node.lookup(K('Annots')),gone=new Set();
  if(!(annots instanceof PDFArray))return;
  for(let i=annots.size()-1;i>=0;i--){
    const one=annots.lookup(i);
    if(one instanceof PDFDict&&one.get(K('Subtype'))?.toString()==='/Link')continue;
    if(annots.get(i) instanceof PDFRef)gone.add(annots.get(i).tag);
    annots.remove(i);
  }
  const prune=(list,depth=0)=>{
    if(!(list instanceof PDFArray)||depth>12)return;
    for(let i=list.size()-1;i>=0;i--){
      const ref=list.get(i),field=list.lookup(i),kids=field instanceof PDFDict&&field.lookup(K('Kids'));
      if(kids instanceof PDFArray){prune(kids,depth+1);if(!kids.size())list.remove(i);}
      else if(ref instanceof PDFRef&&gone.has(ref.tag))list.remove(i);
    }
  };
  const form=out.catalog.lookup(K('AcroForm'));
  if(gone.size&&form instanceof PDFDict)prune(form.lookup(K('Fields')));
}
/** Compares a changed page with the original: small areas must be as light as they should be, and no color may be left. */
async function looksRight(source,changed,table,bw,stage) {
  const base=source.getViewport({scale:1}),scale=Math.min(3,Math.sqrt((bw?1.6e6:4e5)/(base.width*base.height)));
  const before=await rasterize(source,source.getViewport({scale}),stage),after=await rasterize(changed,changed.getViewport({scale}),stage);
  try{
    if(before.width!==after.width||before.height!==after.height)return false;
    const now=pixelsOf(after).data;
    for(let k=0;k<now.length;k+=4)if(Math.max(now[k],now[k+1],now[k+2])-Math.min(now[k],now[k+1],now[k+2])>3)return false;
    const want=lightness(pixelsOf(before).data),got=lightness(now),width=before.width,height=before.height,block=bw?16:8;
    let far=0,blocks=0,all=0;
    for(let y=0;y<height;y+=block)for(let x=0;x<width;x+=block){
      let sum=0,count=0;
      for(let v=y;v<Math.min(height,y+block);v++)for(let u=x;u<Math.min(width,x+block);u++){const i=v*width+u;sum+=got[i]-table[want[i]];count++;}
      const off=Math.abs(sum/count);all+=off;blocks++;if(off>(bw?90:28))far++;
    }
    return all/blocks<=(bw?14:5)&&far<=Math.max(2,blocks*(bw?.02:.006));
  }finally{before.width=before.height=after.width=after.height=0;}
}
async function convert(job,setup,progress,stage) {
  const bw=setup.tone==='bw',level=tiers[bw?'bw':'gray'][setup.quality],table=shades(setup);
  if(!level)throw Error('Choose a picture quality.');
  const originals=job.doc.getPages(),total=job.pdf.numPages,bytes=new Uint8Array(await job.file.arrayBuffer());
  const out=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false}),pages=out.getPages();
  const look={table,bw,same:table.every((value,i)=>value===i),jpeg:level.photo||82,viewer:{pdfjs,settings:viewing}},recolor=recolorer(PDFLib,out,look);
  const say=(text,n)=>{progress(text);stage.set(text,n,total);};
  const changed=[],pictures=[];
  for(let n=1;n<=total;n++){
    say('Changing page '+n+' of '+total+'…',(n-1)*.8);
    await stageYield();checkStageCancel(stage);
    const source=await job.pdf.getPage(n);
    if(staysAsItIs(await plainKind(source,originals[n-1]),setup.tone))continue;
    if(!bw){
      const base=source.getViewport({scale:1}),canvas=await rasterize(source,source.getViewport({scale:Math.min(1.5,Math.sqrt(1.5e6/(base.width*base.height)))}),stage);
      const color=hasColor(pixelsOf(canvas).data);canvas.width=canvas.height=0;
      if(!color)continue;
    }
    try{await recolor.page(pages[n-1]);changed.push(n);}
    catch(error){checkStageCancel(stage);console.info('Page '+n+' becomes a picture: '+error.message);pictures.push(n);}
    checkStageCancel(stage);
  }
  const count=changed.length+pictures.length;
  if(!count)return {
    bytes,pages:total,changed:0,name:job.file.name,original:true,
    resultTitle:bw?'No change needed':'No grayscale conversion needed',
    note:bw?'Every page is already black and white, so your file was kept as it was.':'No page has color, so your file was kept as it was.'
  };
  const save=()=>{dropUnreferenced(PDFLib,out);return out.save({useObjectStreams:true});};
  let result;
  if(changed.length){
    result=await save();checkStageCancel(stage);
    const task=pdfjs.getDocument({data:result.slice(),...viewing});
    try{
      const fresh=await task.promise;
      for(const [i,n] of changed.entries()){
        say('Comparing page '+n+' with your original…',total*(.8+.2*i/changed.length));
        await stageYield();checkStageCancel(stage);
        let right=false;
        try{right=await looksRight(await job.pdf.getPage(n),await fresh.getPage(n),table,bw,stage);}catch{checkStageCancel(stage);}
        if(!right){console.info('Page '+n+' becomes a picture: it did not look like the original.');pictures.push(n);}
      }
    }finally{void task.destroy();}
  }
  let limited=0;
  if(pictures.length){
    for(const n of pictures){
      say('Drawing page '+n+'…',total);await stageYield();checkStageCancel(stage);
      if(await pictureOnPage(out,pages[n-1],await job.pdf.getPage(n),{bw,table,...level},stage))limited++;
    }
    result=await save();
  }
  checkStageCancel(stage);
  const notes=[];
  if(pictures.length){
    pictures.sort((a,b)=>a-b);
    const list=pictures.length>12?pictures.length+' pages':(pictures.length===1?'Page ':'Pages ')+pictures.join(', ').replace(/, (\d+)$/,' and $1');
    notes.push(list+(pictures.length===1?' is':' are')+' now a picture, because the colors there could not be changed one by one. Text there can’t be selected.');
  }
  if(result.length>job.file.size*1.05)notes.push('The new PDF is larger than your original ('+sizeText(result.length)+', was '+sizeText(job.file.size)+').'+(setup.quality==='1'||!pictures.length?'':' For a smaller file, go back and choose Small file.'));
  if(limited)notes.push(limited+(limited===1?' large page was':' large pages were')+' drawn below '+level.dpi+' DPI to fit browser memory.');
  return {bytes:result,pages:total,changed:count,bw,name:(bw?'black-and-white_':'grayscale_')+fileStem(job.file)+'.pdf',note:notes.join(' ')};
}
let building=false;
async function build(job,setup,progress) {
  const stage=beginStageProgress('Checking pages for color…',{cancelAction:()=>{}});
  building=true;
  try{return await convert(job,setup,progress,stage);}
  finally{building=false;stage.end();}
}

/* ---------- The page on the right: before and after, and the list of pages ---------- */
const $=id=>document.getElementById(id);
const form=$('print-form'),frame=$('gs-compare'),nowCanvas=$('gs-now'),newCanvas=$('print-preview'),strip=$('gs-strip'),handle=$('gs-handle');
const sameTag=frame.querySelector('.gs-tag-same'),darkness=$('gs-dark');
const settings=()=>({tone:$('f-tone').value,quality:$('f-quality').value,dark:darkness.value});
let open=null; // the PDF on show: its pages with what was found on them, and the page that is drawn large

const changes=(page,tone)=>tone==='bw'?page.kind!=='bw':page.color;
/** In a small picture thin letters are blurred to gray, so black and white gets a soft limit there; else they would vanish. */
function thumbShades(setup) {
  const table=shades(setup);
  if(setup.tone==='bw'){const limit=160+(Number(setup.dark)||0)*1.5;for(let v=0;v<256;v++)table[v]=Math.max(0,Math.min(255,(v-limit)*255/60));}
  return table;
}
function paintThumb(page,tone,table) {
  if(!page.light)return;
  const {canvas}=page,ctx=canvas.getContext('2d');
  const image=ctx.createImageData(canvas.width,canvas.height);
  if(changes(page,tone))paintShades(image,page.light,table);
  else for(let i=0,k=0;i<page.light.length;i++,k+=4){image.data[k]=image.data[k+1]=image.data[k+2]=page.light[i];image.data[k+3]=255;}
  ctx.putImageData(image,0,0);
}
function tagPage(page,tone) {
  const change=changes(page,tone);
  const text=!page.known?'…':tone==='bw'?(change?'Changes':'Stays'):change?'Turns gray':'No color';
  page.tag.textContent=text;page.tag.classList.toggle('chg',page.known&&change);
  page.button.setAttribute('aria-label','Page '+page.number+(page.known?', '+text.toLowerCase():''));
}
let thumbTimer;
function refreshPages({later=false}={}) {
  clearTimeout(thumbTimer);
  const job=open;if(!job)return;
  const setup=settings(),table=thumbShades(setup);
  for(const page of job.pages)tagPage(page,setup.tone);
  const paint=()=>{if(job===open)for(const page of job.pages)paintThumb(page,setup.tone,table);};
  if(later)thumbTimer=setTimeout(paint,120);else paint();
}
function words() {
  const {tone,quality}=settings(),bw=tone==='bw',by=Number(darkness.value);
  for(const [group,value] of [['gs-tone',tone],['gs-level',quality]])for(const radio of form.querySelectorAll('[name='+group+']')){
    radio.checked=radio.value===value;radio.closest('label').classList.toggle('on',radio.checked);
    if(group==='gs-level')radio.closest('label').querySelector('.oc-sub').textContent=bw?tiers.bw[radio.value].dpi+' DPI':['','lighter photos','good for most','for printing'][radio.value];
  }
  darkness.style.setProperty('--fill',(by+50)+'%');
  const amount=by?(by<0?'Lighter ':'Darker ')+Math.abs(by)*2+'%':'Normal';
  $('gs-dark-now').textContent=amount;darkness.setAttribute('aria-valuetext',amount);
  $('gs-dark-hint').textContent=bw?'Go darker if thin or pale text disappears.':'Go lighter to use less ink, darker if pale text is hard to read.';
  $('gs-quality-hint').textContent=bw?'Only for a page that has to become a picture.':'For photos. Text and lines stay sharp.';
  $('gs-note').textContent='Text stays real text: you can still select and search it, and links and form boxes keep working. A page whose colors can’t be changed one by one becomes a picture; you are told when that happens. Your original file is not changed.';
  $('print-run').textContent=bw?'Create Black and White PDF':'Create Grayscale PDF';
  const pages=open?.pages||[],total=pages.length,known=pages.filter(page=>page.known).length;
  const count=pages.filter(page=>page.known&&changes(page,tone)).length,one=total===1;
  const drag=frame.classList.contains('same')?'':'Drag the line to compare. '; // no line on a page that stays
  if(!total)return;
  if(known<total){
    $('gs-found').textContent=drag+'Checking page '+(known+1)+' of '+total+'…';
    $('gs-summary').textContent='Checking your pages…';return;
  }
  const has=count===1?' has color':' have color',all=one?'This page':count===total?'All '+total+' pages':count+' of '+total+' pages';
  $('gs-found').textContent=!count?(bw?(one?'This page is':'All pages are')+' already black and white.':'No color found.')
    :drag+(bw?all+(count===1?' changes.':' change.'):all+has+'.');
  $('gs-summary').textContent=!count?'Nothing to change: your PDF stays as it is'
    :bw?all+(count===1?' changes':' change')+' · only black and white':all+has+(count===1?' and turns gray':' and turn gray');
}
/** The large page: "Now" and "New PDF" lie on top of each other, the line shows where one ends. */
function drawNew() {
  const large=open?.large;if(!large)return;
  const setup=settings(),page=open.pages[large.number-1],same=page.known&&!changes(page,setup.tone);
  frame.classList.toggle('same',same);sameTag.hidden=!same;
  sameTag.textContent=setup.tone==='bw'?'Stays as it is':'No color, stays as it is';
  words();
  if(same)return;
  large.work.getContext('2d').putImageData(paintShades(large.image,large.light,shades(setup)),0,0);
  put(newCanvas,large.work);
}
function put(target,from) {
  const px=Math.min(devicePixelRatio||1,2),width=Math.max(1,Math.min(from.width,Math.round(frame.clientWidth*px)));
  target.width=width;target.height=Math.max(1,Math.round(width*from.height/from.width));
  const ctx=target.getContext('2d');ctx.imageSmoothingQuality='high';
  ctx.drawImage(from,0,0,target.width,target.height);
}
async function showLarge(job,number) {
  const turn=++job.turn,current=()=>job===open&&turn===job.turn;
  frame.classList.add('waiting');
  try{
    const page=await job.pdf.getPage(number);if(!current())return;
    const base=page.getViewport({scale:1});
    frame.style.setProperty('--shape',base.width/base.height);
    const scale=Math.min(frame.clientWidth*Math.min(devicePixelRatio||1,2)*2/base.width,Math.sqrt(4e6/(base.width*base.height)),200/72*2);
    const canvas=await rasterize(page,page.getViewport({scale}));if(!current()){canvas.width=canvas.height=0;return;}
    const image=pixelsOf(canvas),light=lightness(image.data);
    if(job.large)job.large.work.width=job.large.work.height=0;
    put(nowCanvas,canvas);
    job.large={number,image,light,work:canvas};
    drawNew();
  }catch(error){if(current()){$('finish-status').textContent='Preview unavailable. '+error.message;$('finish-status').classList.add('error');}}
  finally{if(current())frame.classList.remove('waiting');}
}
/** Looks at every page once, small, for color. Runs behind the preview and waits while a PDF is being made. */
async function lookThrough(job) {
  for(const page of job.pages){
    while(building&&job===open)await new Promise(done=>setTimeout(done,250));
    await stageYield();if(job!==open)return;
    try{
      const source=await job.pdf.getPage(page.number),base=source.getViewport({scale:1});
      page.kind=await plainKind(source,job.originals[page.number-1]);
      const small=await rasterize(source,source.getViewport({scale:Math.min(330/base.width,420/base.height)}));
      if(job!==open)return;
      page.color=!page.kind&&hasColor(pixelsOf(small).data);
      const {canvas}=page,shrink=Math.min(1,124/small.width,168/small.height);
      canvas.width=Math.max(1,Math.round(small.width*shrink));canvas.height=Math.max(1,Math.round(small.height*shrink));
      const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingQuality='high';
      ctx.drawImage(small,0,0,canvas.width,canvas.height);small.width=small.height=0;
      page.light=lightness(pixelsOf(canvas).data);
    }catch{if(job!==open)return;page.color=true;} // a page that can't be drawn small is left to the real run
    page.known=true;
    const setup=settings();tagPage(page,setup.tone);paintThumb(page,setup.tone,thumbShades(setup));words();
    if(job.large?.number===page.number)drawNew();
  }
}
const view={
  open(active,go) {
    const pages=Array.from({length:active.pdf.numPages},(_,i)=>{
      const number=i+1,button=document.createElement('button'),box=document.createElement('span'),canvas=document.createElement('canvas'),label=document.createElement('b'),tag=document.createElement('span');
      button.type='button';button.className='gs-page';box.className='gs-thumb';canvas.width=canvas.height=0;label.textContent=number;
      box.append(canvas);button.append(box,label,tag);button.onclick=()=>go(number);
      return {number,button,canvas,tag,known:false,color:false,kind:'',light:null};
    });
    const job=open={pdf:active.pdf,originals:active.doc.getPages(),pages,turn:0,large:null};
    strip.replaceChildren(...pages.map(page=>page.button));strip.hidden=pages.length===1;strip.scrollTop=0;
    setCut(50);refreshPages();words();
    requestAnimationFrame(()=>{if(job===open)void lookThrough(job);});
    return ()=>{
      if(open!==job)return;
      open=null;strip.replaceChildren();for(const canvas of [nowCanvas,newCanvas])canvas.width=canvas.height=0;
    };
  },
  show(number) {
    words();
    const job=open;if(!job)return;
    refreshPages({later:true});
    job.pages.forEach(page=>{if(page.number===number)page.button.setAttribute('aria-current','true');else page.button.removeAttribute('aria-current');});
    const button=job.pages[number-1].button,top=button.offsetTop-strip.offsetTop;
    if(top<strip.scrollTop||top+button.offsetHeight>strip.scrollTop+strip.clientHeight)strip.scrollTop=top-6;
    if(job.large?.number===number&&job.width===frame.clientWidth)drawNew();
    else{job.width=frame.clientWidth;void showLarge(job,number);}
  }
};
// The cards set the two lists behind them, which "Reset" and "settings used last time" also use.
form.addEventListener('change',event=>{
  const target={'gs-tone':'f-tone','gs-level':'f-quality'}[event.target.name];
  if(target)$(target).value=event.target.value;
  words();
},true);
let queued=false;
darkness.addEventListener('input',()=>{
  words();refreshPages({later:true});
  if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;drawNew();});}
});
// The line: drag it, click beside it, or use the arrow keys on the round handle.
let cut=50;
function setCut(value) {
  cut=Math.min(100,Math.max(0,value));
  frame.style.setProperty('--cut',cut+'%');
  handle.setAttribute('aria-valuenow',Math.round(cut));handle.setAttribute('aria-valuetext',Math.round(cut)+'% now, '+Math.round(100-cut)+'% new PDF');
}
const follow=event=>{const box=frame.getBoundingClientRect();setCut((event.clientX-box.left)/box.width*100);};
let dragging=false;
frame.addEventListener('pointerdown',event=>{
  if(event.button||frame.classList.contains('same'))return;
  dragging=true;try{frame.setPointerCapture(event.pointerId);}catch{ /* the pointer is gone already */ }
  if(event.pointerType==='mouse')follow(event);
});
frame.addEventListener('pointermove',event=>{if(dragging)follow(event);});
for(const type of ['pointerup','pointercancel','lostpointercapture'])frame.addEventListener(type,()=>{dragging=false;});
handle.addEventListener('keydown',event=>{
  const to={ArrowLeft:cut-5,ArrowDown:cut-5,ArrowRight:cut+5,ArrowUp:cut+5,Home:0,End:100}[event.key];
  if(to===undefined)return;
  event.preventDefault();setCut(to);
});
words();
startPrintTool({
  view,build,countPreview:job=>job.pdf.numPages,resultLabel:'Page',
  filename:file=>'grayscale_'+fileStem(file)+'.pdf',
  countResultLabel:out=>out.original ? out.pages+(out.pages===1?' unchanged page':' unchanged pages')
    : out.changed+' of '+out.pages+(out.pages===1?' page ':' pages ')+(out.bw?'changed to black and white':'turned gray')+(out.changed<out.pages?' · the others stay as they were':''),
  describe:(_job,_setup,index,total)=>({label:'Page '+index+' of '+total})
});
