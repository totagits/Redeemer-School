import React, {useEffect,useRef,useState} from 'react';
import {ShieldCheck, School, Bus, BusFront, Users, CircleAlert} from 'lucide-react';
import {StudentSafetyQrScanner} from './StudentSafetyQrScanner.tsx';

type Trip={id:string;label:string;direction:string};
type Preview={student:{name:string;studentNumber:string};state:string;version:number;guardians:{id:string;name:string}[]};
type History={id:string;action:string;state:string;recorded_at:string;first_name:string;last_name:string;student_number:string};
const labels:Record<string,string>={GATE_IN:'Campus arrival',GATE_RELEASE:'Release to verified guardian',BUS_PICKUP:'Board school bus',BUS_RELEASE:'Bus release to verified guardian',BUS_TO_CAMPUS:'Bus to campus handover',CAMPUS_TO_BUS:'Campus to bus handover',GUARDIAN:'Released to guardian',CAMPUS:'Campus supervision',BUS_INBOUND:'Inbound bus supervision',BUS_OUTBOUND:'Outbound bus supervision',UNKNOWN:'No verified event'};
const field='w-full rounded-lg border border-slate-300 bg-white p-3 text-sm';
const button='w-full rounded-lg bg-blue-700 px-4 py-3 font-bold text-white disabled:opacity-50';
async function api(path:string,csrf:string,body?:Record<string,unknown>){
 const response=await fetch('/api/student-safety/'+path,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}:{})});
 const json=await response.json().catch(()=>({}));if(!response.ok)throw new Error(json.error||'Student safety workspace is unavailable.');
 return json;
}
export function StudentSafetyFamily(){
 const [events,setEvents]=useState<History[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const refresh=async()=>{setLoading(true);setError('');try{const r=await api('family-history','');setEvents(r.events);}catch(e){setEvents([]);setError(e instanceof Error?e.message:'Unable to load history.');}finally{setLoading(false);}};
 useEffect(()=>{void refresh();},[]);
 return <section className="space-y-4 rounded-2xl border bg-white p-5"><h2 className="text-xl font-bold">Student supervision history</h2><p className="text-sm text-slate-600">Verified events for children you are authorized to view. These are recorded events, not live location or a guarantee of physical presence.</p>
 <button className={button} disabled={loading} onClick={refresh}>Refresh history</button>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{loading?<p>Loading…</p>:events.length===0?<p>No available verified events in the last 30 days.</p>:<ul className="space-y-2">{events.map(e=><li key={e.id} className="rounded-lg border p-3"><strong>{e.first_name} {e.last_name}</strong><p>{labels[e.action]||e.action}</p><p className="text-sm text-slate-600">{labels[e.state]||e.state} · {new Date(e.recorded_at).toLocaleString('en-GB',{timeZone:'Africa/Monrovia'})} GMT</p></li>)}</ul>}</section>;
}
export function StudentSafetyWorkspace({csrfToken,roles,permissions}:{csrfToken:string;roles:string[];permissions:string[]}){
 const scanner=permissions.includes('safety.scan')&&roles.some(r=>['SECURITY_OFFICER','BUS_OPERATOR'].includes(r));
 const manager=permissions.includes('safety.manage')&&roles.some(r=>['SCHOOL_ADMIN','CAMPUS_ADMIN','PRINCIPAL'].includes(r));
 const security=roles.includes('SECURITY_OFFICER'),driver=roles.includes('BUS_OPERATOR');
 const [trips,setTrips]=useState<Trip[]>([]),[tripId,setTripId]=useState(''),[token,setToken]=useState('');
 const [preview,setPreview]=useState<Preview|null>(null),[photo,setPhoto]=useState(''),[match,setMatch]=useState(false);
 const [action,setAction]=useState(''),[mode,setMode]=useState<'event'|'handoff'|'approval'>(scanner?'event':'approval');
 const [guardian,setGuardian]=useState(''),[guardianMatch,setGuardianMatch]=useState(false);
 const [approval,setApproval]=useState(''),[handoff,setHandoff]=useState(''),[approved,setApproved]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const requestId=useRef('');const photoRef=useRef('');const generation=useRef(0);
 const clearScan=()=>{generation.current++;setToken('');setPreview(null);setMatch(false);setGuardian('');setGuardianMatch(false);setApproval('');setHandoff('');setApproved(false);setAction('');requestId.current='';if(photoRef.current)URL.revokeObjectURL(photoRef.current);photoRef.current='';setPhoto('');};
 useEffect(()=>()=>{generation.current++;if(photoRef.current)URL.revokeObjectURL(photoRef.current);},[]);
 useEffect(()=>{if(scanner)api('trips',csrfToken).then(r=>setTrips(r.trips)).catch(e=>setError(e.message));},[scanner,csrfToken]);
 const scan=async(value:string)=>{
   clearScan();setNotice('');setError('');setBusy(true);const v=generation.current;
   try{
     const response=await api('preview',csrfToken,{token:value,tripId:tripId||null});
     if(v!==generation.current)return;
     if(scanner&&mode!=='approval'){
       const r=await fetch('/api/student-safety/photo',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify({token:value,tripId:tripId||null})});
       if(!r.ok)throw new Error('Approved student photo unavailable. Do not record the event.');
       const blob=await r.blob();if(v!==generation.current)return;
       if(!['image/jpeg','image/png'].includes(blob.type))throw new Error('Approved student photo unavailable.');
       photoRef.current=URL.createObjectURL(blob);setPhoto(photoRef.current);
     }
     setToken(value);setPreview(response);requestId.current=crypto.randomUUID();
   }catch(e){if(v===generation.current){clearScan();setError(e instanceof Error?e.message:'Verification failed.');}}finally{setBusy(false);}
 };
 let options:string[]=[];
 if(preview){
   if(mode==='approval'&&manager&&preview.state==='CAMPUS')options=['GATE_RELEASE','CAMPUS_TO_BUS'];
   if(mode==='handoff'){
     if(driver&&preview.state==='BUS_INBOUND')options.push('BUS_TO_CAMPUS');
     if(security&&preview.state==='CAMPUS')options.push('CAMPUS_TO_BUS');
   }
   if(mode==='event'){
     if(['UNKNOWN','GUARDIAN'].includes(preview.state)){if(security)options.push('GATE_IN');if(driver)options.push('BUS_PICKUP');}
     if(preview.state==='BUS_INBOUND'&&security)options.push('BUS_TO_CAMPUS');
     if(preview.state==='CAMPUS'){if(security)options.push('GATE_RELEASE');if(driver)options.push('CAMPUS_TO_BUS');}
     if(preview.state==='BUS_OUTBOUND'&&driver)options.push('BUS_RELEASE');
   }
 }
 const release=mode==='event'&&['GATE_RELEASE','BUS_RELEASE'].includes(action);
 const needsHandoff=mode==='event'&&['CAMPUS_TO_BUS','BUS_TO_CAMPUS'].includes(action);
 const needsApproval=mode==='event'&&['GATE_RELEASE','CAMPUS_TO_BUS'].includes(action);
 const canSubmit=!!preview&&options.includes(action)&&!busy&&(mode==='approval'?approved:match&&!!photo)&&(!release||(guardian&&guardianMatch))&&(!needsHandoff||handoff.trim())&&(!needsApproval||approval.trim())&&(!['BUS_PICKUP','BUS_RELEASE','BUS_TO_CAMPUS','CAMPUS_TO_BUS'].includes(action)||mode==='approval'||tripId);
 const submit=async()=>{
   if(!canSubmit||!preview)return;
   setBusy(true);setError('');setNotice('');
   try{
     const body={token,action,tripId:tripId||null,expectedVersion:preview.version,identityMatched:match};
     if(mode==='approval'){
       const r=await api('departure-approvals',csrfToken,{...body,approved});
       setNotice('Departure approval reference: '+r.approval.id+' — expires in 15 minutes. Provide this to the authorized releasing officer.');
     }else if(mode==='handoff'){
       const r=await api('handoffs',csrfToken,body);
       setNotice('Handover confirmation reference: '+r.handoff.id+' — expires in 5 minutes. Provide this to the receiving officer.');
     }else{
       const r=await api('events',csrfToken,{...body,requestId:requestId.current,guardianId:release?guardian:null,guardianIdentityMatched:release&&guardianMatch,approvalId:needsApproval?approval.trim():null,handoffId:needsHandoff?handoff.trim():null});
       setNotice('Recorded: '+(labels[r.event.action]||r.event.action)+'. Eligible guardian notifications are queued; SMS delivery is not yet confirmed.');
     }
     clearScan();
   }catch(e){setError(e instanceof Error?e.message:'Unable to record event. Scan again if the state changed.');}finally{setBusy(false);}
 };
 return <section className="mx-auto max-w-xl space-y-4 rounded-2xl bg-slate-50 p-3 sm:p-5">
   <h2 className="text-2xl font-bold text-slate-900">Student Safety & Guardian Connect</h2>
   <p className="text-sm text-slate-600">Record verified supervision events using a phone camera. Do not operate while driving. A scan alone never authorizes release.</p>
   {notice&&<p role="status" className="break-all rounded-lg border border-green-200 bg-green-50 p-3 text-green-800">{notice}</p>}
   {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
   <label className="block text-sm font-semibold">Workflow<select className={field} disabled={busy} value={mode} onChange={e=>{clearScan();setMode(e.target.value as typeof mode);setNotice('');setError('');}}>{scanner&&<><option value="event">Record supervision event</option><option value="handoff">Confirm counterpart handover</option></>}{manager&&<option value="approval">Approve campus departure</option>}</select></label>
   {scanner&&mode!=='approval'&&<label className="block text-sm font-semibold">Active assigned trip<select className={field} disabled={busy} value={tripId} onChange={e=>{clearScan();setTripId(e.target.value);}}><option value="">Campus gate only</option>{trips.map(t=><option key={t.id} value={t.id}>{t.label} ({t.direction})</option>)}</select></label>}
   <StudentSafetyQrScanner onCredential={scan} disabled={busy||(driver&&!security&&mode!=='approval'&&!tripId)}/>
   {preview&&<div className="space-y-3 rounded-xl border bg-white p-4">
     <div className="flex items-center gap-3">{photo&&<img className="h-20 w-20 rounded-lg object-cover" src={photo} alt="Approved student identity photograph"/>}<div><strong className="text-lg">{preview.student.name}</strong><p>{preview.student.studentNumber}</p><p className="text-sm text-slate-600">Last recorded: {labels[preview.state]||preview.state}</p></div></div>
     {mode!=='approval'&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={match} onChange={e=>setMatch(e.target.checked)} disabled={busy}/>I physically matched the learner to the approved identity photo.</label>}
     <label className="block text-sm font-semibold">Action<select className={field} disabled={busy} value={action} onChange={e=>{setAction(e.target.value);setGuardian('');setGuardianMatch(false);setApproval('');setHandoff('');setApproved(false);requestId.current=crypto.randomUUID();}}><option value="">Select action</option>{options.map(o=><option key={o} value={o}>{labels[o]}</option>)}</select></label>
     {!options.length&&<p className="text-sm text-amber-800">No valid actions for the current role and supervision state. Escalate to school administration.</p>}
     {release&&<><label className="block text-sm font-semibold">Authorized guardian<select className={field} disabled={busy} value={guardian} onChange={e=>{setGuardian(e.target.value);setGuardianMatch(false);}}><option value="">Select guardian</option>{preview.guardians.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label><label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy} checked={guardianMatch} onChange={e=>setGuardianMatch(e.target.checked)}/>I physically verified the selected guardian against approved identification and school pickup policy.</label></>}
     {needsHandoff&&<label className="block text-sm font-semibold">Counterpart handover reference<input className={field} disabled={busy} value={handoff} onChange={e=>setHandoff(e.target.value)} autoComplete="off"/></label>}
     {needsApproval&&<label className="block text-sm font-semibold">Manager departure approval reference<input className={field} disabled={busy} value={approval} onChange={e=>setApproval(e.target.value)} autoComplete="off"/></label>}
     {mode==='approval'&&<label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy} checked={approved} onChange={e=>setApproved(e.target.checked)}/>I reviewed the school dismissal policy and authorize this departure request. The release officer must independently verify the learner and recipient.</label>}
     <button className={button} disabled={!canSubmit} onClick={submit}>{busy?'Processing…':mode==='approval'?'Issue departure approval':mode==='handoff'?'Confirm handover':'Record verified event'}</button>
     <button className="w-full rounded-lg border p-3" disabled={busy} onClick={clearScan}>Cancel scan</button>
   </div>}
 </section>;
}

type SupervisionRow={student_id:string;student_number:string;first_name:string;last_name:string;campus_name:string|null;state:string;action:string|null;recorded_at:string|null};
const oversightStates=['CAMPUS','BUS_INBOUND','BUS_OUTBOUND','GUARDIAN','UNKNOWN'];
const supervisionCardVisuals:Record<string,{Icon:typeof ShieldCheck;badge:string;description:string;title:string}>={
 SUPERVISED:{Icon:ShieldCheck,badge:'bg-emerald-100 text-emerald-700',description:'Students in recorded school custody',title:'Under school supervision'},
 CAMPUS:{Icon:School,badge:'bg-emerald-100 text-emerald-700',description:'Verified campus arrivals',title:'On campus'},
 BUS_INBOUND:{Icon:Bus,badge:'bg-blue-100 text-blue-700',description:'Students in inbound transport',title:'Inbound school bus'},
 BUS_OUTBOUND:{Icon:BusFront,badge:'bg-blue-100 text-blue-700',description:'Students in outbound transport',title:'Outbound school bus'},
 GUARDIAN:{Icon:Users,badge:'bg-emerald-100 text-emerald-700',description:'Verified guardian handovers',title:'Released to guardians'},
 UNKNOWN:{Icon:CircleAlert,badge:'bg-amber-100 text-amber-700',description:'No recorded safety event',title:'No verified scan'},
};
const supervised=(r:SupervisionRow)=>['CAMPUS','BUS_INBOUND','BUS_OUTBOUND'].includes(r.state);
export function StudentSupervisionDashboard(){
 const [rows,setRows]=useState<SupervisionRow[]|null>(null),[updated,setUpdated]=useState(''),[error,setError]=useState(''),[filter,setFilter]=useState('ALL'),[search,setSearch]=useState(''),[refreshKey,setRefreshKey]=useState(0);
 useEffect(()=>{
  let cancelled=false;let running=false;
  const refresh=async()=>{
   if(running)return;running=true;
   try{const r=await api('supervision','');if(!cancelled){setRows(r.students);setUpdated(r.updatedAt);setError('');}}
   catch(e){if(!cancelled){setRows(null);setUpdated('');setError(e instanceof Error?e.message:'Unable to load supervision.');}}
   finally{running=false;}
  };
  void refresh();const timer=window.setInterval(refresh,30000);
  return()=>{cancelled=true;window.clearInterval(timer);};
 },[refreshKey]);
 const filtered=(rows||[]).filter(r=>(filter==='ALL'||(filter==='SUPERVISED'?supervised(r):r.state===filter))&&
  [r.first_name,r.last_name,r.student_number,r.campus_name].join(' ').toLowerCase().includes(search.toLowerCase().trim()));
 const cards=[{key:'SUPERVISED',label:'Under school supervision',total:rows?.filter(supervised).length},...oversightStates.map(state=>({key:state,label:labels[state],total:rows?.filter(r=>r.state===state).length}))];
 const timestamp=(value:string)=>new Date(value).toLocaleString('en-GB',{timeZone:'Africa/Monrovia'})+' GMT';
 return <section className="space-y-5">
  <div className="rounded-2xl bg-slate-950 p-5 text-white"><p className="text-xs font-bold tracking-widest text-blue-200">STUDENT SAFETY &amp; GUARDIAN CONNECT</p><h2 className="mt-2 text-2xl font-bold">Student supervision dashboard</h2><p className="mt-2 text-sm text-slate-200">Monitor the latest verified QR ID event for each student. Recorded custody status is not GPS tracking or proof of current physical presence.</p></div>
  {error&&<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">{error} No current counts are available.</p>}
  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cards.map(card=>{const {Icon,badge,description,title}=supervisionCardVisuals[card.key];return <button type="button" key={card.key} onClick={()=>setFilter(card.key)} aria-pressed={filter===card.key} className={'rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-blue-600 '+(filter===card.key?'border-blue-700 ring-2 ring-blue-200':'border-slate-200')}><div className="mb-3 flex items-center justify-between gap-3"><span className={'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl '+badge}><Icon aria-hidden="true" className="h-6 w-6" strokeWidth={2}/></span><span className="text-3xl font-bold tabular-nums text-slate-950">{card.total??'—'}</span></div><p className="font-bold text-slate-950">{title}</p><p className="mt-1 text-xs leading-relaxed text-slate-600">{description}</p></button>;})}</div>
  <div className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
   <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-bold">Student roster</h3><p className="text-xs text-slate-600">{updated?'Last refreshed: '+timestamp(updated):'Awaiting verified data'} · refreshes every 30 seconds</p></div><button type="button" className="rounded-lg border px-4 py-2 text-sm font-semibold" onClick={()=>setRefreshKey(k=>k+1)}>Refresh supervision</button></div>
   <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Search students<input className={field} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, ID or campus"/></label><label className="text-sm font-semibold">Supervision status<select className={field} value={filter} onChange={e=>setFilter(e.target.value)}><option value="ALL">All students</option><option value="SUPERVISED">Under school supervision</option>{oversightStates.map(state=><option key={state} value={state}>{labels[state]}</option>)}</select></label></div>
   {rows===null?<p className="text-sm text-slate-600">{error?'Unable to display roster. Refresh to retry.':'Loading supervision data…'}</p>:<><p className="text-sm text-slate-600">{filtered.length} of {rows.length} students</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b bg-slate-50"><tr>{['Student','Campus','Last recorded status','Last verified event','Recorded time (GMT)'].map(h=><th scope="col" className="p-3" key={h}>{h}</th>)}</tr></thead><tbody>{filtered.map(r=><tr key={r.student_id} className="border-b"><td className="p-3"><strong>{r.first_name} {r.last_name}</strong><div className="text-xs text-slate-600">{r.student_number}</div></td><td className="p-3">{r.campus_name||'Unassigned'}</td><td className="p-3"><span className={'inline-block rounded-full px-2 py-1 text-xs font-semibold '+(supervised(r)?'bg-emerald-100 text-emerald-900':r.state==='GUARDIAN'?'bg-blue-100 text-blue-900':'bg-slate-100 text-slate-700')}>{labels[r.state]||r.state}</span></td><td className="p-3">{r.action?labels[r.action]||r.action:'—'}</td><td className="p-3 whitespace-nowrap">{r.recorded_at?timestamp(r.recorded_at):'No verified scan'}</td></tr>)}</tbody></table></div>{filtered.length===0&&<p className="py-4 text-sm text-slate-600">No students match this filter.</p>}</>}
   <p className="text-xs text-slate-600">Older open supervision records remain visible until a verified handoff or release is recorded; check unusual or outdated entries with the responsible staff.</p>
  </div>
 </section>;
}
