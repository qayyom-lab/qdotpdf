import { dropUnreferenced } from './pdf-clean.js';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';

export const compressionLevels = {
  low: { quality:.86, edge:2500, pixels:6e6, minimum:8000 },
  mid: { quality:.70, edge:1700, pixels:3e6, minimum:6000 },
  high:{ quality:.52, edge:1100, pixels:1.35e6, minimum:4000 }
};
const jpegData = (canvas, quality) => new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',quality));
const capSourcePixels = 36e6;
function reconstructRgb(bytes,width,height,components,predictor) {
  const stride=width*components,expected=stride*height;
  if(predictor===1)return bytes.length===expected?bytes:undefined;
  const out=new Uint8Array(expected);
  if(predictor===2){
    if(bytes.length!==expected)return;
    out.set(bytes);
    for(let y=0;y<height;y++)for(let x=components;x<stride;x++){const k=y*stride+x;out[k]+=out[k-components];}
    return out;
  }
  if(predictor<10||predictor>15||bytes.length!==expected+height)return;
  const paeth=(a,b,c)=>{
    const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);
    return pa<=pb&&pa<=pc?a:pb<=pc?b:c;
  };
  for(let y=0;y<height;y++){
    const offset=y*(stride+1),filter=bytes[offset],row=y*stride;
    if(filter>4)return;
    for(let x=0;x<stride;x++){
      const a=x>=components?out[row+x-components]:0,b=y?out[row+x-stride]:0,c=y&&x>=components?out[row+x-stride-components]:0;
      out[row+x]=bytes[offset+1+x]+(filter===1?a:filter===2?b:filter===3?(a+b)>>1:filter===4?paeth(a,b,c):0);
    }
  }
  return out;
}
async function inflateImage(bytes,limit){
  if(!globalThis.DecompressionStream)return;
  const reading=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const out=new Uint8Array(limit);let used=0;
  try{
    while(true){
      const {done,value}=await reading.read();
      if(done)return out.subarray(0,used);
      if(used+value.length>limit){void reading.cancel().catch(()=>{});return;}
      out.set(value,used);used+=value.length;
    }
  }finally{reading.releaseLock();}
}
function copyDict(PDFLib,context,original,omit){
  const next=context.obj({});
  for(const [key,value]of original.entries())if(!omit.has(key.toString()))next.set(key,value);
  return next;
}
async function optimizeImage(PDFLib,context,stream,tier){
  const {PDFName,PDFNumber,PDFArray,PDFDict,PDFNull,PDFRawStream}=PDFLib;
  const K=PDFName.of,dict=stream.dict;
  const lookup=(d,k)=>d.lookup(K(k));
  const number=(d,k,fallback)=>{const value=lookup(d,k);return value instanceof PDFNumber?value.asNumber():fallback;};
  const width=number(dict,'Width'),height=number(dict,'Height');
  if(![width,height].every(n=>Number.isInteger(n)&&n>0)||width*height>capSourcePixels||Math.max(width,height)>13500||stream.contents.length<tier.minimum||stream.contents.length>32e6)return;
  if(['ImageMask','Mask','SMask','SMaskInData','Decode','Matte','Alternates','OPI'].some(k=>dict.has(K(k))))return;
  if(number(dict,'BitsPerComponent')!==8)return;
  const cs=lookup(dict,'ColorSpace')?.toString(),components=cs==='/DeviceRGB'?3:cs==='/DeviceGray'?1:0;
  if(!components)return;
  const filter=lookup(dict,'Filter'), decode=lookup(dict,'DecodeParms');
  const filters=filter instanceof PDFArray ? filter.asArray().map(item=>context.lookup(item)) : filter?[filter]:[];
  const kinds=filters.map(item=>item?.toString());
  if(kinds.length>2||kinds.length===2&&!['/ASCII85Decode','/ASCIIHexDecode'].includes(kinds[0]))return;
  const kind=kinds.at(-1)||'';
  if(!['/DCTDecode','/FlateDecode',''].includes(kind))return;
  if(kinds.length===2&&decode&&!(decode instanceof PDFArray))return;
  if(decode instanceof PDFArray&&decode.size()!==kinds.length)return;
  let params=decode instanceof PDFArray?decode.lookup(kinds.length-1):decode;
  const outer=kinds.length===2&&decode instanceof PDFArray?decode.lookup(0):undefined;
  if(outer&&outer!==PDFNull&&!(outer instanceof PDFDict&&outer.entries().length===0))return;
  if(params===PDFNull)params=undefined;
  if(params&&!(params instanceof PDFDict))return;
  if(kind==='/DCTDecode'&&params?.entries().length)return;
  if(!kind&&params?.entries().length)return;
  const factor=Math.min(1,tier.edge/Math.max(width,height),Math.sqrt(tier.pixels/(width*height)));
  const tw=Math.max(1,Math.round(width*factor)),th=Math.max(1,Math.round(height*factor));
  const canvas=document.createElement('canvas');canvas.width=tw;canvas.height=th;
  let full,bitmap;
  try{
    const ctx=canvas.getContext('2d',{alpha:false});ctx.imageSmoothingQuality='high';
    // Some PDF writers wrap image bytes in ASCII85/ASCIIHex.
    const encoded=kinds.length===2?PDFLib.decodePDFRawStream(PDFRawStream.of(context.obj({Filter:filters[0]}),stream.contents)).decode():stream.contents;
    if(kind==='/DCTDecode'){
      // Decode only simple gray/RGB JPEGs; masked or profile-dependent images stay untouched.
      bitmap=await createImageBitmap(new Blob([encoded],{type:'image/jpeg'}));
      if(bitmap.width!==width||bitmap.height!==height)return;
      ctx.drawImage(bitmap,0,0,tw,th);
    }else{
      // The color/row sizes must match the declared image exactly; never guess predictor parameters.
      const predictor=params?number(params,'Predictor',1):1;
      if(predictor!==1&&(number(params,'Colors',1)!==components||number(params,'BitsPerComponent',8)!==8||number(params,'Columns',1)!==width))return;
      if(params?.entries().some(([k])=>!['/Predictor','/Colors','/BitsPerComponent','/Columns'].includes(k.toString())))return;
      const maxExpanded=width*height*components+(predictor>=10?height:0);
      if(maxExpanded>72e6)return;
      const source=kind?await inflateImage(encoded,maxExpanded):encoded;
      if(!source)return;
      const raw=reconstructRgb(source,width,height,components,predictor);if(!raw)return;
      const pixels=new ImageData(width,height);
      for(let i=0,j=0,k=0;i<width*height;i++){
        const x=raw[j++];pixels.data[k++]=x;pixels.data[k++]=components===1?x:raw[j++];pixels.data[k++]=components===1?x:raw[j++];pixels.data[k++]=255;
      }
      full=document.createElement('canvas');full.width=width;full.height=height;
      full.getContext('2d').putImageData(pixels,0,0);
      ctx.drawImage(full,0,0,tw,th);
    }
    const jpeg=await jpegData(canvas,tier.quality);if(!jpeg||jpeg.size>=stream.contents.length*.96||jpeg.size+1024>=stream.contents.length)return;
    const output=new Uint8Array(await jpeg.arrayBuffer());
    const dictionary=copyDict(PDFLib,context,dict,new Set(['/Filter','/DecodeParms','/ColorSpace','/Width','/Height','/BitsPerComponent','/Length','/Intent']));
    for(const [key,value]of Object.entries({Filter:K('DCTDecode'),ColorSpace:K('DeviceRGB'),Width:PDFNumber.of(tw),Height:PDFNumber.of(th),BitsPerComponent:PDFNumber.of(8),Length:PDFNumber.of(output.length)}))dictionary.set(K(key),value);
    return PDFRawStream.of(dictionary,output);
  }finally{bitmap?.close();canvas.width=canvas.height=0;if(full)full.width=full.height=0;}
}
function optimizeUnfilteredContent(PDFLib,doc){
  const {PDFRef,PDFName,PDFArray,PDFRawStream}=PDFLib,ctx=doc.context,refs=new Set(),visited=new Set(),K=PDFName.of;
  function collect(value){
    const deref=value instanceof PDFRef?ctx.lookup(value):value;
    if(deref instanceof PDFArray){if(visited.has(deref))return;visited.add(deref);for(const entry of deref.asArray())collect(entry);}
    else if(value instanceof PDFRef&&deref instanceof PDFRawStream)refs.add(value);
  }
  for(const page of doc.getPages())collect(page.node.get(K('Contents')));
  for(const [ref,value]of ctx.enumerateIndirectObjects()){
    if(value instanceof PDFRawStream&&value.dict.get(K('Subtype'))===K('Form'))refs.add(ref);
  }
  let packed=0;
  for(const ref of refs){
    const stream=ctx.lookup(ref);
    if(!(stream instanceof PDFRawStream)||stream.contents.length<1000||stream.dict.has(K('Filter'))||stream.dict.has(K('DecodeParms')))continue;
    const compressed=ctx.flateStream(stream.contents);
    if(compressed.contents.length+64>=stream.contents.length)continue;
    const dict=copyDict(PDFLib,ctx,stream.dict,new Set(['/Length']));
    dict.set(K('Filter'),K('FlateDecode'));ctx.assign(ref,PDFRawStream.of(dict,compressed.contents));packed++;
  }
  return packed;
}
async function optimize(PDFLib,bytes,level,progress,stage){
  const {PDFRawStream,PDFName,PDFDict}=PDFLib,K=PDFName.of,tier=compressionLevels[level];
  if(!tier)throw Error('Choose a compression level.');
  const doc=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false}),ctx=doc.context;
  checkStageCancel(stage);
  const objects=[...ctx.enumerateIndirectObjects()];
  if(doc.catalog.has(K('Perms'))||objects.some(([,obj])=>obj instanceof PDFDict&&(obj.get(K('Type'))===K('Sig')||obj.get(K('FT'))===K('Sig')||obj.has(K('ByteRange'))))){
    return {bytes,original:true,reason:'This PDF contains signature fields or certification. The original was kept to avoid invalidating them.'};
  }
  const images=objects.filter(([,obj])=>obj instanceof PDFRawStream&&obj.dict.get(K('Subtype'))===K('Image'));
  let replaced=0;
  for(const [index,[ref,image]]of images.entries()){
    const label='Checking picture '+(index+1)+' of '+images.length+'…';
    progress(label); stage.set(label,index,images.length);
    await stageYield(); checkStageCancel(stage);
    try{const candidate=await optimizeImage(PDFLib,ctx,image,tier);if(candidate){ctx.assign(ref,candidate);replaced++;}}
    catch{/* Unknown, malformed or browser-unsupported images are kept byte-for-byte. */}
    checkStageCancel(stage);
  }
  stage.set('Optimizing PDF structure…'); await stageYield(); checkStageCancel(stage);
  const packed=optimizeUnfilteredContent(PDFLib,doc);
  const removed=dropUnreferenced(PDFLib,doc);
  progress('Saving optimized PDF…'); stage.set('Saving optimized PDF…');
  await stageYield(); checkStageCancel(stage);
  const output=await doc.save({useObjectStreams:true});
  checkStageCancel(stage);
  if(output.length>=bytes.length)return {bytes,original:true,reason:'This file is already compact or has no safely optimizable images. The original was kept instead of returning a larger or equal file.'};
  return {bytes:output,replaced,packed,removed};
}

export async function compressPdf(PDFLib,bytes,level,progress){
  const stage=beginStageProgress('Optimizing PDF…',{cancelAction:()=>{}});
  try{return await optimize(PDFLib,bytes,level,progress,stage);}
  finally{stage.end();}
}
