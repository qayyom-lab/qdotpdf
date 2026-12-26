import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
import { startPrintTool, fileStem } from './booklet-pdf-job.js?v=stage-1-55-top';

const mm = 72/25.4, edge = 8*mm, gap = 3*mm;
const papers = {a4:[841.89,595.28],a3:[1190.55,841.89],letter:[792,612]};
const paddedCount = job => Math.ceil(job.doc.getPageCount()/4)*4;
const sideCount = job => paddedCount(job)/2;
function sequence(job,binding,index) {
  const padded=paddedCount(job), sheet=Math.floor((index-1)/2), offset=sheet*2;
  const pages=index%2 ? [padded-offset,1+offset] : [2+offset,padded-1-offset];
  if(binding==='rtl')pages.reverse();
  return pages.map(n=>n<=job.doc.getPageCount()?n:null);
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
async function preview(job,setup,index,current) {
  const dims=settings(setup),pages=sequence(job,setup.binding,index);
  const canvas=document.createElement('canvas'),px=780/dims.width*Math.min(devicePixelRatio||1,2);
  canvas.width=Math.ceil(dims.width*px);canvas.height=Math.ceil(dims.height*px);
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  for(const [slot,n] of pages.entries()){
    if(!n||!current())continue;
    const source=await job.pdf.getPage(n),base=source.getViewport({scale:1});
    const frame=fit(dims,slot,base.width,base.height),vp=source.getViewport({scale:frame.scale*px});
    const piece=document.createElement('canvas');piece.width=Math.ceil(vp.width);piece.height=Math.ceil(vp.height);
    await source.render({canvasContext:piece.getContext('2d'),viewport:vp,background:'#fff',annotationMode:0}).promise;
    if(!current())return null;
    ctx.drawImage(piece,frame.x*px,(dims.height-frame.y-base.height*frame.scale)*px,vp.width,vp.height);
  }
  ctx.save();ctx.strokeStyle='#aeb8be';ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(canvas.width/2,0);ctx.lineTo(canvas.width/2,canvas.height);ctx.stroke();ctx.restore();
  return canvas;
}
async function build(job,setup,progress) {
  const stage = beginStageProgress('Preparing the booklet…', { cancelAction: () => {} });
  const dims=settings(setup),pages=job.doc.getPages(),total=sideCount(job);
  try {
  const out=await PDFLib.PDFDocument.create();
  for(let side=1;side<=total;side++){
    const label='Preparing side '+side+' of '+total+'…';
    stage.set(label,side-1,total); progress(label);
    await stageYield();checkStageCancel(stage);
    const output=out.addPage([dims.width,dims.height]);
    for(const [slot,n] of sequence(job,setup.binding,side).entries()){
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
  const bytes=await out.save();checkStageCancel(stage);
  return {bytes,sides:total,blank:paddedCount(job)-pages.length};
  } finally { stage.end(); }
}
startPrintTool({
  preview,build,countPreview:sideCount,resultLabel:'Side',
  filename:file=>'booklet_'+fileStem(file)+'.pdf',
  countResultLabel:out=>(out.sides/2)+(out.sides===2?' sheet, ':' sheets, ')+out.sides+' sides'+(out.blank?' · '+out.blank+(out.blank===1?' blank page added':' blank pages added'):''),
  describe:(job,setup,index,total)=>{
    const [left,right]=sequence(job,setup.binding,index),slot=n=>n?'Page '+n:'Blank';
    return {label:'Sheet '+Math.ceil(index/2)+' of '+(total/2)+' · '+(index%2?'Front':'Back'),
      note:'Left: '+slot(left)+' · Right: '+slot(right)+' · Dashed fold line is preview only.'};
  }
});
