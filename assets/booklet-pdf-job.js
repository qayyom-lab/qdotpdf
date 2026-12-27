import { openJobResult, closeJobResult } from './job-result.js';
import * as pdfjs from './vendor/pdf.min.mjs';
import { isFileDrag, paintPdfPage, showConversionPreview } from './conversion-refinements.js?v=stage-1-48';
import { thumbnailZoom, resultThumbnailZoom } from './thumbnail-zoom.js';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const viewPdf = bytes => pdfjs.getDocument({ data: bytes.slice(), isEvalSupported:false, cMapPacked:true,
  cMapUrl:new URL('cmaps/',vendor).href,standardFontDataUrl:new URL('standard_fonts/',vendor).href }).promise;
const dispose = doc => { if (doc) void doc.destroy().catch(() => {}); };
const e = id => document.getElementById(id);
export function fileStem(file) { return file.name.replace(/\.pdf$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').trim() || 'Document'; }

function mountThumbs(container, doc, label, browse) {
  const entries = [];
  container.replaceChildren();
  for (let n=1; n<=doc.numPages; n++) {
    const card = document.createElement(browse ? 'button' : 'figure');
    card.className = 'pdf-print-thumb';
    if (browse) {
      card.type='button';
      card.setAttribute('aria-label','Preview source page '+n);
      card.onclick=() => {
        const canvas = document.createElement('canvas');
        showConversionPreview('Source page '+n,canvas,() => paintPdfPage(doc,n,canvas,1180,1480));
      };
    }
    const canvas=document.createElement('canvas'); canvas.width=canvas.height=0;
    const image=document.createElement('div'); image.className='pdf-print-thumb-image'; image.append(canvas);
    const caption=document.createElement(browse?'span':'figcaption'); caption.textContent=label+' '+n;
    card.append(image,caption); container.append(card);
    entries.push({card,canvas,n});
  }
  let active=true;
  const paint = async ({card,canvas,n}) => {
    if (!active) return;
    try { await paintPdfPage(doc,n,canvas,158,205); }
    catch { if (active) card.dataset.failed='true'; }
  };
  const lookup=new WeakMap(entries.map(entry=>[entry.card,entry]));
  const observer=new IntersectionObserver(items=>{
    for (const item of items) if (item.isIntersecting) { observer.unobserve(item.target); void paint(lookup.get(item.target)); }
  },{root:browse?null:container,rootMargin:'160px'});
  for (const {card} of entries) observer.observe(card);
  return () => { active=false; observer.disconnect(); };
}
// `view` (Grayscale): the tool draws its own page view and list of pages instead of the shared preview and source pages.
export function startPrintTool({ build, preview, countPreview, countResultLabel, resultLabel, filename, describe, view }) {
  const pick=e('pick'), drop=e('drop'), status=e('finish-status'), filebar=e('print-filebar'), work=e('print-workspace'),
    form=e('print-form'), result=e('finish-done'), run=e('print-run'), out=e('print-download'), strip=e('print-output'),
    source=e('print-sources'), live=e('print-preview'), number=e('print-preview-number'),
    previous=e('print-prev'), next=e('print-next');
  const sourceZoom=view?null:thumbnailZoom(source,{initial:112,min:90,max:210});
  const resultZoom=resultThumbnailZoom(strip,{initial:150,min:90,max:230});
  if(sourceZoom)e('print-source-head').append(sourceZoom);
  strip.before(resultZoom);
  const defaults = [...form.querySelectorAll('select,input')].map(input=>({input,value:input.value,checked:input.checked}));
  let active, outputDoc, url, stopSource, stopOutput, loading=false, running=false;
  let previewTimer, previewVersion=0, loadVersion=0, resultVersion=0, viewNumber=1;
  const setStatus=(text='',error=false)=>{status.textContent=text;status.classList.toggle('error',error);};
  const clearResult=()=>{
    ++resultVersion; stopOutput?.(); stopOutput=undefined; dispose(outputDoc); outputDoc=undefined;
    strip.replaceChildren(); if(url)URL.revokeObjectURL(url); url=undefined;
    out.removeAttribute('href');
    strip.style.removeProperty('--qdot-thumb-size');
    resultZoom.querySelector('input').value=resultZoom.querySelector('input').defaultValue;
  };
  const lock=(locked)=>{ work.inert=filebar.inert=locked;run.disabled=locked; };
  const layout=()=>Object.fromEntries(new FormData(form));
  const renderPreview=()=>{
    if(!active)return;
    clearTimeout(previewTimer);
    const job=active, setup=layout(), version=++previewVersion, total=countPreview(job,setup);
    viewNumber=Math.max(1,Math.min(total,viewNumber));
    const index=viewNumber;
    const update=describe(job,setup,index,total);
    number.textContent=update.label;
    previous.disabled=index<=1;next.disabled=index>=total;
    if(view){view.show(index,setup);return;}
    e('print-preview-note').textContent=update.note || '';
    delete live.dataset.ready;
    previewTimer=setTimeout(async()=>{
      try{
        const canvas=await preview(job,setup,index,()=>version===previewVersion);
        if(!canvas || version!==previewVersion)return;
        live.width=canvas.width;live.height=canvas.height;live.getContext('2d').drawImage(canvas,0,0);
        live.dataset.ready='true';
      }catch(error){ if(version===previewVersion)setStatus('Preview unavailable. '+error.message,true); }
    },60);
  };
  const reset=()=>{
    if(running||loading)return;
    for(const {input,value,checked}of defaults){input.value=value;if(input.type==='checkbox')input.checked=checked;}
    if(sourceZoom){
      source.style.removeProperty('--qdot-thumb-size');
      sourceZoom.querySelector('input').value=sourceZoom.querySelector('input').defaultValue;
    }
    viewNumber=1;
    if(active){setStatus('Settings reset. Your PDF is still loaded.');renderPreview();}
  };
  const clearJob=()=>{
    if(running||loading||!confirm('Clear this job and start over? Download any results you want to keep first.'))return;
    ++loadVersion;++previewVersion;clearTimeout(previewTimer);stopSource?.();stopSource=undefined;
    dispose(active?.pdf);active=undefined;clearResult();reset();source?.replaceChildren();
    closeJobResult(result);document.body.classList.remove('has-files');e('finish').classList.remove('has-job-file');
    work.hidden=filebar.hidden=true;drop.hidden=false;live.width=live.height=0;setStatus();pick.focus();
  };
  const load=async(file)=>{
    if(!file||running)return;
    if(!/\.pdf$/i.test(file.name)&&file.type!=='application/pdf'){setStatus('Choose a PDF file.',true);return;}
    const version=++loadVersion;loading=true;lock(true);setStatus('Opening PDF…');
    let pdf;
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      const doc=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false});
      if(!doc.getPageCount())throw Error('This PDF does not contain any pages.');
      pdf=await viewPdf(bytes);
      if(version!==loadVersion){dispose(pdf);return;}
      ++previewVersion; stopSource?.(); dispose(active?.pdf); clearResult();
      active={file,doc,pdf}; viewNumber=1;
      e('print-file-info').textContent=file.name+' · '+pdf.numPages+(pdf.numPages===1?' page':' pages');
      closeJobResult(result); document.body.classList.add('has-files'); e('finish').classList.add('has-job-file');
      drop.hidden=true;filebar.hidden=work.hidden=false;
      stopSource=view?view.open(active,number=>{viewNumber=number;renderPreview();}):mountThumbs(source,pdf,'Page',true);setStatus();renderPreview();
    }catch(error){dispose(pdf);if(version===loadVersion)setStatus('Could not open this PDF. If it is password protected, unlock it first. '+error.message,true);}
    finally{if(version===loadVersion){loading=false;lock(false);}}
  };
  form.onsubmit=async(event)=>{
    event.preventDefault();if(!active||running||loading)return;
    running=true;lock(true);setStatus('Preparing your PDF…');clearResult();
    try{
      const output=await build(active,layout(),setStatus);
      url=URL.createObjectURL(new Blob([output.bytes],{type:'application/pdf'}));out.href=url;out.download=output.name || filename(active.file);
      if(document.body.dataset.finish === 'grayscale-pdf'){
        result.querySelector('h2').textContent=output.resultTitle || 'PDF ready!';
        out.textContent=output.original ? 'Download Original PDF' : 'Download PDF';
      }
      const caution=e('print-result-note'); // seen on the finish page, above the pages
      if(caution){caution.textContent=output.note||'';caution.hidden=!output.note;}
      e('print-result-info').textContent=countResultLabel(output)+' · '+out.download+(output.note?' · '+output.note:'');
      setStatus();openJobResult(result);
      const version=resultVersion;
      try{
        const pdf=await viewPdf(output.bytes);
        if(version!==resultVersion)dispose(pdf);
        else{outputDoc=pdf;stopOutput=mountThumbs(strip,pdf,resultLabel,false);}
      }catch{if(version===resultVersion)e('print-result-info').textContent+=' · Preview unavailable. Your PDF can still be downloaded.';}
    }catch(error){clearResult();if(error.name==='AbortError')setStatus('Canceled. Your PDF is still loaded.');else setStatus('Could not create the PDF. '+error.message,true);}
    finally{running=false;lock(false);}
  };
  pick.onchange=()=>{const file=pick.files[0];pick.value='';void load(file);};
  e('print-change').onclick=()=>window.qdotChangeFile(()=>pick.click());
  e('print-reset').onclick=reset;e('print-start').onclick=e('print-result-start').onclick=clearJob;
  e('print-back').onclick=()=>{closeJobResult(result,form.querySelector('select,input'));renderPreview();};
  previous.onclick=()=>{viewNumber--;renderPreview();};next.onclick=()=>{viewNumber++;renderPreview();};
  form.onchange=()=>{if(!view)viewNumber=1;renderPreview();};
  window.addEventListener('resize',()=>{if(result.hidden)renderPreview();});
  const dropLabel=drop.querySelector('.qdot-drop-title');
  function clearDrop(){drop.classList.remove('pdf-print-drop-active');dropLabel.textContent='Drop your PDF here';}
  for(const type of ['dragenter','dragover'])document.addEventListener(type,event=>{
    if(!isFileDrag(event))return;
    event.preventDefault();
    if(drop.contains(event.target)&&result.hidden){event.dataTransfer.dropEffect='copy';drop.classList.add('pdf-print-drop-active');dropLabel.textContent='Drop PDF here';}
  });
  drop.addEventListener('dragleave',event=>{if(!event.relatedTarget||!drop.contains(event.relatedTarget))clearDrop();});
  document.addEventListener('drop',event=>{
    if(!isFileDrag(event))return;
    event.preventDefault();clearDrop();
    if(result.hidden&&!running)void load(event.dataTransfer.files[0]);
  });
  pick.disabled=false;
  const name=document.body.dataset.printIcon;
  const icon=e('print-heading-icon');
  if(icon&&window.qdotHomeIcon)icon.innerHTML=window.qdotHomeIcon(name);
}
