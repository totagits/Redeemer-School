/** CR80 design profile for local, driver-managed Magicard Enduro printing.
 * No printer credentials or hardware APIs are accessed by the browser.
 */
export type StudentIdPrintMode = 'CR80' | 'A4';
export const CR80_WIDTH_MM=85.60;
export const CR80_HEIGHT_MM=53.98;
export const ENDURO_DPI=300;
export const ENDURO_RASTER={width:1016,height:642} as const;
export type StudentIdPrintFields={
  school:string; name:string; studentNumber:string; studentClass:string;
  year:string; issued:string; expires:string; logoUrl:string; photoDataUrl:string; primaryColor:string; accentColor:string;
};
export function escapePrintHtml(value:string){
  return value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]||char));
}
/** Use whole printer dots per module, including the four-module quiet zone. */
export function enduroQrGeometry(symbolModules:number){
  if(!Number.isInteger(symbolModules)||symbolModules<21||symbolModules>177)throw new Error('Invalid QR dimensions.');
  const totalModules=symbolModules+8;
  const dotsPerModule=Math.floor(300/totalModules);
  if(dotsPerModule<4)throw new Error('Credential QR is too dense for the approved card profile.');
  return {totalModules,dotsPerModule,millimetres:totalModules*dotsPerModule*25.4/ENDURO_DPI};
}
/** Generated QR markup must originate from the school QR renderer, never user input. */
export function buildStudentIdPrintHtml(fields:StudentIdPrintFields,mode:StudentIdPrintMode,qrSvg:string,symbolModules:number){
  const qr=enduroQrGeometry(symbolModules);
  if(!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(fields.photoDataUrl)) throw new Error('Approved JPEG/PNG photograph is required for printing.');
  const f=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,escapePrintHtml(v)])) as StudentIdPrintFields;
  const nameSize=fields.name.length>64?7.2:fields.name.length>39?8.2:9.6;
  const schoolSize=fields.school.length>55?7.2:fields.school.length>36?8.2:9.2;
  const validHex=(v:string,fallback:string)=>/^#[0-9a-f]{6}$/i.test(v)?v:fallback;
  const primary=validHex(fields.primaryColor,"#071d3e"),accent=validHex(fields.accentColor,"#fbbf24");
  const isCard=mode==='CR80';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Student ID card</title>
<style>
@page { size: ${isCard?CR80_WIDTH_MM+'mm '+CR80_HEIGHT_MM+'mm':'A4 portrait'}; margin:${isCard?'0':'12mm'}; }
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:white;font-family:Arial,Helvetica,sans-serif}
.card{width:${CR80_WIDTH_MM}mm;height:${CR80_HEIGHT_MM}mm;display:grid;grid-template-rows:11mm 34mm 8.98mm;overflow:hidden;background:#fff;color:#091b32;break-inside:avoid;page-break-inside:avoid}
.card *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.heading{display:flex;align-items:center;gap:2mm;background:${primary};color:white;padding:1.8mm 3mm}
.logo{width:7.5mm;height:7.5mm;object-fit:contain;flex:none;background:white;border-radius:50%;padding:.35mm}
.heading-copy{min-width:0;flex:1}
.school{font-weight:800;font-size:${schoolSize}pt;line-height:1.08;overflow-wrap:anywhere}
.caption{font-size:6pt;letter-spacing:.45px;margin-top:.6mm;color:${accent};font-weight:bold}
.middle{display:grid;grid-template-columns:17mm minmax(0,1fr) 25.6mm;gap:2mm;padding:2mm 3mm;align-items:center}
.photo{width:17mm;height:23mm;object-fit:cover;border:.25mm solid #d1d5db;border-radius:1mm}
.details{min-width:0;font-size:6.7pt;line-height:1.18;overflow-wrap:anywhere}
.name{font-size:${nameSize}pt;font-weight:800;line-height:1.1;margin-bottom:1.2mm}
.details div+div{margin-top:.75mm}
.qr{width:25.6mm;text-align:center;justify-self:end}
.qr svg{display:block;margin:0 auto;width:${qr.millimetres.toFixed(3)}mm;height:${qr.millimetres.toFixed(3)}mm;background:#fff}
.scan{font-size:5.6pt;line-height:1.1;font-weight:700;margin-top:.6mm}
.foot{border-top:.3mm solid #d1d5db;background:#f2f5f8;padding:1.8mm 3mm;display:flex;justify-content:space-between;align-items:center;font-size:6.4pt;gap:2mm}
.foot b{font-size:5.2pt;display:block;text-transform:uppercase;color:#475569}
.toolbar{padding:10px 20px;color:#0f172a;font-size:14px;line-height:1.5}
.toolbar button{padding:8px 14px;color:white;background:#075985;border:0;border-radius:5px;cursor:pointer}
.toolbar button:disabled{opacity:.4}
@media screen{body{background:#e2e8f0}.card{margin:16px 20px;box-shadow:0 2px 8px #94a3b8}}
@media print{.toolbar{display:none!important}html,body{margin:0!important;padding:0!important}.card{margin:0!important;box-shadow:none}}
</style></head><body>
<div class="toolbar"><strong>${isCard?'Magicard Enduro / CR80 single-sided':'A4 office print / PDF'}</strong><br>
${isCard?'Select the Magicard Enduro driver, CR80, landscape, front only, actual size (100%), no margins or headers. Do not fit to paper.':'Select A4 and actual size (100%).'}<br><span id="status" role="status">Preparing card assets…</span> <button id="print" disabled>Print</button> <button id="close">Close</button></div>
<article class="card"><div class="heading"><img class="logo" src="${f.logoUrl}" alt=""><div class="heading-copy"><div class="school">${f.school}</div><div class="caption">STUDENT IDENTIFICATION CARD</div></div></div>
<div class="middle"><img class="photo" src="${f.photoDataUrl}" alt="Approved student photograph"><div class="details"><div class="name">${f.name}</div><div>ID: <strong>${f.studentNumber}</strong></div><div>Class: ${f.studentClass}</div><div>Year: ${f.year}</div></div><div class="qr">${qrSvg}<div class="scan">SCAN TO VERIFY</div></div></div>
<div class="foot"><span><b>Issued</b>${f.issued}</span><span><b>Valid until</b>${f.expires}</span></div></article>
<script>
const btn=document.getElementById('print'),status=document.getElementById('status');
document.getElementById('close').onclick=()=>window.close();
btn.onclick=()=>window.print();
(async()=>{
  try{
    await Promise.all(Array.from(document.images).map(img=>img.decode()));
    const middle=document.querySelector('.middle'), details=document.querySelector('.details'), heading=document.querySelector('.heading-copy');
    if(details.scrollHeight>middle.clientHeight-8||heading.scrollHeight>heading.parentElement.clientHeight-5)throw Error('The name or school details do not fit. Ask the registrar to review the card.');
    status.textContent='Ready. Check the preview and select Print.';btn.disabled=false;
  }catch(e){status.textContent='Cannot print: '+(e.message||'Card image failed to load.');}
})();
<\/script></body></html>`;
}
