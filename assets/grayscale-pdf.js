import { startPrintTool, fileStem } from './booklet-pdf-job.js?v=stage-1-55-top';
import { dropUnreferenced } from './pdf-clean.js';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';
import { OPS, AnnotationMode } from './vendor/pdf.min.mjs';

const tiers = {
  120:{ dpi:120, jpeg:.72 },
  160:{ dpi:160, jpeg:.80 },
  200:{ dpi:200, jpeg:.87 }
};
function toGray(canvas,{skipNeutral=false}={}) {
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const raster=ctx.getImageData(0,0,canvas.width,canvas.height), pixels=raster.data;
  if(skipNeutral){
    let chromatic=false;
    for(let k=0;k<pixels.length;k+=4){
      if(pixels[k]!==pixels[k+1]||pixels[k+1]!==pixels[k+2]){chromatic=true;break;}
    }
    if(!chromatic)return false;
  }
  // Rec. 709 luminance weights, converted to neutral gray; alpha preserved.
  for(let k=0;k<pixels.length;k+=4){
    const gray=Math.round(.2126*pixels[k]+.7152*pixels[k+1]+.0722*pixels[k+2]);
    pixels[k]=pixels[k+1]=pixels[k+2]=gray;
  }
  ctx.putImageData(raster,0,0);
  return true;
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
async function preview(job,setup,index,current) {
  const page=await job.pdf.getPage(index);if(!current())return null;
  const base=page.getViewport({scale:1}),px=Math.min(devicePixelRatio||1,2);
  const scale=Math.min(680/base.width,820/base.height)*px;
  const canvas=await rasterize(page,page.getViewport({scale}));if(!current())return null;
  toGray(canvas,{skipNeutral:true});
  return canvas;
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
async function clearlyNeutralVector(source,page) {
  const {PDFDict,PDFArray,PDFName}=PDFLib,K=PDFName.of;
  try{
    const annots=page.node.lookup(K('Annots'));
    if(annots&&(!(annots instanceof PDFArray)||annots.size()))return false;
    const resources=page.node.Resources();
    const objects=resources?.lookup(K('XObject'));
    if(objects&&(!(objects instanceof PDFDict)||objects.entries().length))return false;
    const fonts=resources?.lookup(K('Font'));
    if(fonts&&(!(fonts instanceof PDFDict)||fonts.entries().some(([key])=>{
      const font=fonts.lookup(key);
      return !(font instanceof PDFDict)||!['/Type0','/Type1','/TrueType','/MMType1','/CIDFontType0','/CIDFontType2'].includes(font.get(K('Subtype'))?.toString());
    })))return false;
    const ops=await source.getOperatorList({annotationMode:AnnotationMode.DISABLE});
    return ops.fnArray.every((op,i)=>{
      if(textOps.has(op))return true;
      if(op!==OPS.setStrokeRGBColor&&op!==OPS.setFillRGBColor)return false;
      const rgb=ops.argsArray[i];
      return rgb?.length===3&&rgb[0]===rgb[1]&&rgb[1]===rgb[2];
    });
  }catch{return false;}
}
async function convert(job,setup,progress,stage) {
  const level=tiers[setup.quality];
  if(!level)throw Error('Select a valid raster quality.');
  const {dpi,jpeg}=level,out=await PDFLib.PDFDocument.create(),originals=job.doc.getPages();
  const maxPixels=9e6,maxEdge=5200;
  let limited=0,rasterized=0;
  const neutral=[];
  for(let n=1;n<=job.pdf.numPages;n++){
    const label='Checking page '+n+' of '+job.pdf.numPages+'…';
    progress(label);stage.set(label,n-1,job.pdf.numPages);
    await stageYield();checkStageCancel(stage);
    const source=await job.pdf.getPage(n),sourcePage=originals[n-1];
    const plain=await clearlyNeutralVector(source,sourcePage);checkStageCancel(stage);
    if(plain){neutral.push(n-1);continue;}
    const base=source.getViewport({scale:1,rotation:0});
    const wanted=dpi/72,scale=Math.min(wanted,Math.sqrt(maxPixels/(base.width*base.height)),maxEdge/Math.max(base.width,base.height));
    const canvas=await rasterize(source,source.getViewport({scale,rotation:0}),stage);
    try{
      if(!toGray(canvas,{skipNeutral:true})){
        neutral.push(n-1);continue;
      }
      rasterized++;
      if(scale+1e-6<wanted)limited++;
      const image=await out.embedJpg(new Uint8Array(await(await toJpeg(canvas,jpeg)).arrayBuffer()));
      const media=sourcePage.getMediaBox(),crop=sourcePage.getCropBox(),[l,b,r,t]=source.view;
      if(!(r>l&&t>b&&media.width>0&&media.height>0))throw Error('Page '+n+' has invalid dimensions.');
      const page=out.addPage([media.width,media.height]);
      page.setMediaBox(media.x,media.y,media.width,media.height);
      page.setCropBox(crop.x,crop.y,crop.width,crop.height);
      page.setRotation(PDFLib.degrees(source.rotate));
      const units=source.userUnit;
      if(Number.isFinite(units)&&units>0&&units!==1)page.node.set(PDFLib.PDFName.of('UserUnit'),PDFLib.PDFNumber.of(units));
      page.drawImage(image,{x:l,y:b,width:r-l,height:t-b});
    }finally{canvas.width=canvas.height=0;}
    checkStageCancel(stage);
  }
  checkStageCancel(stage);
  const pages=job.pdf.numPages;
  if(!rasterized)return {
    bytes:new Uint8Array(await job.file.arrayBuffer()),pages,rasterized,name:job.file.name,original:true,
    resultTitle:'No grayscale conversion needed',
    note:'No visible color was found at the selected resolution. The original was kept unchanged.'
  };
  stage.set('Saving grayscale PDF…');await stageYield();checkStageCancel(stage);
  if(neutral.length){
    const copies=await out.copyPages(job.doc,neutral);
    copies.forEach((page,i)=>out.insertPage(neutral[i],page));
  }
  dropUnreferenced(PDFLib,out);
  const bytes=await out.save({useObjectStreams:true}),notes=[];
  checkStageCancel(stage);
  if(bytes.length>job.file.size){
    const increase=Math.round(100*(bytes.length/job.file.size-1));
    notes.push('Warning: the grayscale PDF is '+(increase>0?increase+'% larger':'larger')+' than the original because colored content was converted to images. If file size matters, keep the original or try a lower resolution.');
  }
  if(limited)notes.push(limited+(limited===1?' large page was':' large pages were')+' rendered below '+dpi+' DPI to fit browser memory.');
  return {bytes,pages,rasterized,note:notes.join(' ')};
}
async function build(job,setup,progress) {
  const stage=beginStageProgress('Checking pages for color…',{cancelAction:()=>{}});
  try{return await convert(job,setup,progress,stage);}
  finally{stage.end();}
}
startPrintTool({
  preview,build,countPreview:job=>job.pdf.numPages,resultLabel:'Page',
  filename:file=>'grayscale_'+fileStem(file)+'.pdf',
  countResultLabel:out=>out.original ? out.pages+(out.pages===1?' unchanged page':' unchanged pages')
    : out.rasterized+' of '+out.pages+(out.pages===1?' page converted':' pages converted')+(out.rasterized<out.pages?' · neutral pages kept':''),
  describe:(_job,_setup,index,total)=>({label:'Page '+index+' of '+total,note:'The selected density applies only to pages with visible color. Pages already neutral are not rasterized.'})
});
