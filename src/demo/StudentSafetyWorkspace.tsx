import React, {useEffect,useRef,useState} from 'react';
import {StudentSafetyQrScanner} from './StudentSafetyQrScanner.tsx';

type Trip={id:string;label:string;direction:string};
type Ref={id:string;action:string;tripId?:string;actor?:string};
type Preview={handoffs?:Ref[];approvals?:Ref[];student:{name:string;studentNumber:string};state:string;version:number;guardians:{id:string;name:string}[]};
type History={notification?:string;message?:string;id:string;action:string;state:string;recorded_at:string;first_name:string;last_name:string;student_number:string};
const labels:Record<string,string>={GATE_IN:'Campus arrival',GATE_RELEASE:'Release to verified guardian',BUS_PICKUP:'Board school bus',BUS_RELEASE:'Bus release to verified guardian',BUS_TO_CAMPUS:'Bus to campus handover',CAMPUS_TO_BUS:'Campus to bus handover',GUARDIAN:'Released to guardian',CAMPUS:'Campus supervision',BUS_INBOUND:'Inbound bus supervision',BUS_OUTBOUND:'Outbound bus supervision',UNKNOWN:'No verified event'};
const field='w-full rounded-lg border border-slate-300 bg-white p-3 text-sm';
const button='w-full rounded-lg bg-blue-700 px-4 py-3 font-bold text-white disabled:opacity-50';
async function api(path:string,csrf:string,body?:Record<string,unknown>){
 const response=await fetch('/api/student-safety/'+path,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)}:{})});
 const json=await response.json().catch(()=>({}));if(!response.ok)throw new Error(json.error||'Student safety workspace is unavailable.');
 return json;
}
export function StudentSafetyFamily({manager=false}:{manager?:boolean}){
 const [events,setEvents]=useState<History[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const refresh=async()=>{setLoading(true);setError('');try{const r=await api('family-history','');setEvents(r.events);}catch(e){setEvents([]);setError(e instanceof Error?e.message:'Unable to load history.');}finally{setLoading(false);}};
 useEffect(()=>{void refresh();},[]);
 return <section className="space-y-4 rounded-2xl border bg-white p-5"><h2 className="text-xl font-bold">{manager?"School safety audit trail":"Student supervision history"}</h2><p className="text-sm text-slate-600">Fictional learner events and simulated guardian alerts. These are recorded events, not live location or a guarantee of physical presence.</p>
 <button className={button} disabled={loading} onClick={refresh}>Refresh history</button>
 {error&&<p role="alert" className="text-red-700">{error}</p>}{loading?<p>Loading…</p>:events.length===0?<p>No available verified events in the last 30 days.</p>:<ul className="space-y-2">{events.map(e=><li key={e.id} className="rounded-lg border p-3"><strong>{e.first_name} {e.last_name}</strong><p>{labels[e.action]||e.action}</p><p className="text-sm text-slate-600">{labels[e.state]||e.state} · {new Date(e.recorded_at).toLocaleString('en-GB',{timeZone:'Africa/Monrovia'})} GMT</p><p className="mt-2 text-sm font-semibold text-emerald-800">{e.notification}</p><p className="text-sm text-slate-600">{e.message}</p></li>)}</ul>}</section>;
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
       setNotice('Recorded: '+(labels[r.event.action]||r.event.action)+'. Guardian alert simulated — no real SMS sent. Switch to Parent / guardian to view the event.');
     }
     clearScan();
   }catch(e){setError(e instanceof Error?e.message:'Unable to record event. Scan again if the state changed.');}finally{setBusy(false);}
 };
 return <section className="mx-auto max-w-xl space-y-4 rounded-2xl bg-slate-50 p-3 sm:p-5">
   <h2 className="text-2xl font-bold text-slate-900">Student Safety & Guardian Connect</h2>
   <p className="text-sm text-slate-600">Walk through a fictional school day. On an actual deployment, scan using the phone camera only while stationary. A scan alone never authorizes release. All references and SMS alerts here are simulated.</p>
   {notice&&<p role="status" className="break-all rounded-lg border border-green-200 bg-green-50 p-3 text-green-800">{notice}</p>}
   {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
   <label className="block text-sm font-semibold">Workflow<select className={field} disabled={busy} value={mode} onChange={e=>{clearScan();setMode(e.target.value as typeof mode);setNotice('');setError('');}}>{scanner&&<><option value="event">Record supervision event</option><option value="handoff">Confirm counterpart handover</option></>}{manager&&<option value="approval">Approve campus departure</option>}</select></label>
   {scanner&&mode!=='approval'&&<label className="block text-sm font-semibold">Active assigned trip<select className={field} disabled={busy} value={tripId} onChange={e=>{clearScan();setTripId(e.target.value);}}><option value="">Campus gate only</option>{trips.map(t=><option key={t.id} value={t.id}>{t.label} ({t.direction})</option>)}</select></label>}
   <StudentSafetyQrScanner onCredential={scan} disabled={busy||(driver&&!security&&mode!=='approval'&&!tripId)}/>
   {preview&&<div className="space-y-3 rounded-xl border bg-white p-4">
     <div className="flex items-center gap-3">{photo&&<img className="h-20 w-20 rounded-lg object-cover" src={photo} alt="Approved student identity photograph"/>}<div><strong className="text-lg">{preview.student.name}</strong><p>{preview.student.studentNumber}</p><p className="text-sm text-slate-600">Last recorded: {labels[preview.state]||preview.state}</p></div></div>
     {mode!=='approval'&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={match} onChange={e=>setMatch(e.target.checked)} disabled={busy}/>Simulate matching the learner to the approved fictional identity photo.</label>}
     <label className="block text-sm font-semibold">Action<select className={field} disabled={busy} value={action} onChange={e=>{setAction(e.target.value);setGuardian('');setGuardianMatch(false);setApproval('');setHandoff('');setApproved(false);requestId.current=crypto.randomUUID();}}><option value="">Select action</option>{options.map(o=><option key={o} value={o}>{labels[o]}</option>)}</select></label>
     {!options.length&&<p className="text-sm text-amber-800">No valid actions for the current role and supervision state. Escalate to school administration.</p>}
     {release&&<><label className="block text-sm font-semibold">Authorized guardian<select className={field} disabled={busy} value={guardian} onChange={e=>{setGuardian(e.target.value);setGuardianMatch(false);}}><option value="">Select guardian</option>{preview.guardians.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label><label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy} checked={guardianMatch} onChange={e=>setGuardianMatch(e.target.checked)}/>Simulate checking the selected guardian’s approved identity and pickup authorization.</label></>}
     {needsHandoff&&<label className="block text-sm font-semibold">Counterpart handover reference<input className={field} disabled={busy} value={handoff} onChange={e=>setHandoff(e.target.value)} autoComplete="off"/>{preview.handoffs?.filter(r=>r.action===action&&r.tripId===tripId).map(r=><button key={r.id} type="button" onClick={()=>setHandoff(r.id)} className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Use available counterpart reference: {r.id}</button>)}</label>}
     {needsApproval&&<label className="block text-sm font-semibold">Manager departure approval reference<input className={field} disabled={busy} value={approval} onChange={e=>setApproval(e.target.value)} autoComplete="off"/></label>}
     {mode==='approval'&&<label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy} checked={approved} onChange={e=>setApproved(e.target.checked)}/>I reviewed the school dismissal policy and authorize this departure request. The release officer must independently verify the learner and recipient.</label>}
     <button className={button} disabled={!canSubmit} onClick={submit}>{busy?'Processing…':mode==='approval'?'Issue departure approval':mode==='handoff'?'Confirm handover':'Record verified event'}</button>
     <button className="w-full rounded-lg border p-3" disabled={busy} onClick={clearScan}>Cancel scan</button>
   </div>}
 </section>;
}

