import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {buildStudentIdPrintHtml,enduroQrGeometry,CR80_WIDTH_MM,CR80_HEIGHT_MM,ENDURO_RASTER} from './studentIdPrint.ts';
import {qrcodegen} from './qrcodegen.ts';
const card={school:"Demo Academy & School",name:"Avery <Sample>",studentNumber:"DEMO-001",studentClass:"Grade 8",year:"2026/27",issued:"TEST ONLY",expires:"NOT VALID",logoUrl:"https://example.invalid/logo.png",photoDataUrl:"data:image/png;base64,AAAA",primaryColor:"#071d3e",accentColor:"#fbbf24"};
const payload='RIA1.00000000-0000-4000-8000-000000000000.'+'x'.repeat(43);
const qr=qrcodegen.QrCode.encodeText(payload,qrcodegen.QrCode.Ecc.MEDIUM);
const svg='<svg viewBox="-4 -4 45 45"><rect fill="#fff"/></svg>';
test('real format geometry: whole printer dots, full 4-module quiet zone',()=>{
  assert.equal(CR80_WIDTH_MM,85.6);assert.equal(CR80_HEIGHT_MM,53.98);
  assert.deepEqual(ENDURO_RASTER,{width:1016,height:642});
  const g=enduroQrGeometry(qr.size);assert.equal(g.totalModules,qr.size+8);
  assert.ok(g.dotsPerModule>=4);assert.ok(g.millimetres<=25.4);
});
test('direct card and office printing are separate page sizes',()=>{
  const direct=buildStudentIdPrintHtml(card,'CR80',svg,qr.size);
  assert.match(direct,/@page \{ size: 85\.6mm 53\.98mm; margin:0;/);
  assert.match(direct,/front only, actual size \(100%\)/);
  assert.match(direct,/Avery &lt;Sample&gt;/);
  assert.match(direct,/Demo Academy &amp; School/);
  assert.match(direct,/background:#071d3e/);
  assert.match(direct,/document\.images/);
  assert.match(direct,/\.toolbar\{display:none!important\}/);
  assert.match(buildStudentIdPrintHtml(card,'A4',svg,qr.size),/@page \{ size: A4 portrait; margin:12mm;/);
});
test('reject absent/unsupported photo and excessively dense QR',()=>{
  assert.throws(()=>buildStudentIdPrintHtml({...card,photoDataUrl:''},'CR80',svg,qr.size),/photograph/);
  assert.throws(()=>enduroQrGeometry(177),/too dense/);
  assert.throws(()=>enduroQrGeometry(3),/Invalid/);
});
test('sanitize brand colors and HTML text',()=>{
  const html=buildStudentIdPrintHtml({...card,primaryColor:'red;display:none',name:'<script>alert(1)</script>'},'CR80',svg,qr.size);
  assert.ok(!html.includes('red;display:none'));assert.ok(!html.includes('<script>alert(1)</script>'));
});
