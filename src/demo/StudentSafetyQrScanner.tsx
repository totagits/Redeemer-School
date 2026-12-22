import React, { useEffect, useRef, useState } from 'react';
import decodeQR from '../logic/jsQRDecoder.js';
import { SAMPLE_TOKEN } from './safetyDemoApi.mjs';
const qrImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAM0AAADNAQAAAAAzx8nEAAACP0lEQVR4nO2YPY7bMBSE51kGqI7OCaiL2NI2aXOeBZw1d2Ugx1rLPkFuQN6ArEICsiaF4S7erUQV2dcJU8wHPr3hjxAPKq8eKcCX9D9IIAMA4WjUhL3BTo8AcGAqTXggT3GN2AE+nQFzQyuNcZUaeoQ66f42N7Kazesz6YjcAR7i7exej6VofS0BRp/m93ogVUzQFgk4AltjwWkJjFeRLo5Gv8Xc4OKtF9kUxgDv5TiEyqU2HG7fpQc2/mzqM46mpsmNegNQczOT18MiOSK1pOOEymGne5fa0qsBkj3VQGtSG/aAhL1BGwqnKMgAk3aaTk2aTp00XVokzAHde2kgfo0kfm3UaUavfxdJa1LL3qlJ90wSKnJYYFIAX5+jNbj43Oj3zXMDRLtAirq0NVmwNWrIL1q5GrowBshQEUIySdiDQ9gbddLlm6KtVxOuTU2jHLZGDWlXuikgw+G2tXEIFdUQKmJXejXWAAA9rUZT//lmffz+23oOP+bw+jTMAU2mlqNBy9FAFkhR2ttp+BZawhGpeFNWQOQQV3qN1IY9eJrV6wNJr42e4ugxGOVyF5XDeYH4illw4Rr5JeZWT7g2tbAwxv30FSqHnaZLOxxY/hddAVFEVnoEe29NfQnXpvwOe7+1AZDWWJ+4qVzulsC4So0ojRoCoIfwKup9swAGAGhrsN0cDbbGInazen0gxd4l4LnBOZJ6CAtgVEzQI/JT+OVyp0XSdrMAxqtIF62vEbOgDTDyFApjyNcT3Jf0oP4Cz65g/H+njcMAAAAASUVORK5CYII=';

// Camera only reads a credential; scanning NEVER commits a movement or a release.
// Parent component must clear prior verification, resolve ID server-side, and require
// staff confirmation (plus pickup/handover authorization when applicable).
export function StudentSafetyQrScanner({onCredential, disabled=false}: {
  onCredential: (credential:string)=>void;
  disabled?:boolean;
}) {
  const video=useRef<HTMLVideoElement>(null);
  const callback=useRef(onCredential);
  callback.current=onCredential;
  const [active,setActive]=useState(false);
  const [error,setError]=useState('');
  const [manual,setManual]=useState('');
  useEffect(()=>{
    if(!active || disabled)return;
    let cancelled=false;
    let stream:MediaStream|undefined;
    let timer:number|undefined;
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const stop=()=>{if(timer!==undefined)window.clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());if(video.current)video.current.srcObject=null;};
    const scan=()=>{
      if(cancelled)return;
      const v=video.current;
      if(v && ctx && v.readyState>=2 && v.videoWidth>0){
        const scale=Math.min(1,960/v.videoWidth);
        canvas.width=Math.round(v.videoWidth*scale);
        canvas.height=Math.round(v.videoHeight*scale);
        try{
          ctx.drawImage(v,0,0,canvas.width,canvas.height);
          const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
          const result=decodeQR(pixels.data,pixels.width,pixels.height);
          const value=result?.data?.trim();
          if(value===SAMPLE_TOKEN){
            stop();setActive(false);callback.current(value);return;
          }
        }catch{stop();setActive(false);setError('Camera frames could not be read. Use the credential entry option.');return;}
      }
      timer=window.setTimeout(scan,180);
    };
    const start=async()=>{
      try{
        if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)
          throw new Error('A secure HTTPS connection and available phone camera are required.');
        stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
        if(cancelled){stop();return;}
        if(!video.current)throw new Error('Camera preview unavailable.');
        video.current.srcObject=stream;
        await video.current.play();
        if(!cancelled)scan();
      }catch{
        stop();if(!cancelled){setActive(false);setError('Camera unavailable or permission denied. Enable camera access or enter the credential.');}
      }
    };
    void start();
    return()=>{cancelled=true;stop();};
  },[active,disabled]);

  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
    <h2 className="text-lg font-bold text-slate-900">Student ID scanner</h2>
    <p className="text-sm text-slate-600">Use the sample QR ID. On a second device, you can scan this fictional card using the phone camera. Do not enter real learner credentials.</p>
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3"><img src={qrImage} alt="Fictional demo student QR code" className="h-28 w-28 rounded bg-white p-1"/><div className="flex-1"><p className="font-bold text-emerald-950">Avery Sample · DEMO-001</p><p className="text-xs text-slate-600">Fictional QR card; no production signature or child data.</p><button type="button" disabled={disabled} onClick={()=>{setActive(false);setError('');onCredential(SAMPLE_TOKEN);}} className="mt-2 rounded-lg bg-emerald-800 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">Scan demo QR (simulate)</button></div></div>
    {active&&!disabled?<div className="space-y-2"><video ref={video} muted playsInline autoPlay aria-label="Student QR scanner camera preview" className="aspect-video w-full rounded-lg bg-slate-900 object-contain"/><button type="button" onClick={()=>setActive(false)} className="w-full rounded-lg border px-4 py-3 font-semibold">Stop camera</button></div>:<button type="button" disabled={disabled} onClick={()=>{setError('');setActive(true);}} className="w-full rounded-lg bg-blue-700 px-4 py-3 font-bold text-white disabled:opacity-50">Start phone camera</button>}
    <form className="space-y-2" onSubmit={e=>{e.preventDefault();const token=manual.trim();if(token!==SAMPLE_TOKEN){setError('Only the displayed fictional demonstration credential is accepted.');return;}setError('');setActive(false);setManual('');onCredential(token);}}>
      <label className="block text-sm font-semibold" htmlFor="safety-credential">Enter signed QR credential instead</label>
      <input id="safety-credential" value={manual} onChange={e=>setManual(e.target.value)} disabled={disabled} autoComplete="off" spellCheck={false} maxLength={100} className="w-full rounded-lg border px-3 py-3" placeholder="RIA1.…"/>
      <button type="submit" disabled={disabled||!manual.trim()} className="w-full rounded-lg border px-4 py-3 font-semibold disabled:opacity-50">Verify credential</button>
    </form>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}

