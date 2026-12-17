import React,{useEffect,useState} from 'react';
import {ArrowRight,GraduationCap,ShieldCheck,Users,Wallet,BookOpen,ClipboardList,Boxes,FileBarChart,Settings,UserRound} from 'lucide-react';
import {OperationsWorkspace} from '../components/OperationsWorkspace';
import type {SchoolAccount} from '../components/SignInPage';
import {createDemoStore,rolePermissions} from './demoData';
const roles=[
 ['SCHOOL_ADMIN','Administrator','School-wide setup, finance and operations',Settings],
 ['PRINCIPAL','Principal','Academic oversight, results and approvals',GraduationCap],
 ['REGISTRAR','Registrar','Applications, enrollment and learner records',ClipboardList],
 ['TEACHER','Teacher','Class roll call, marks and learning materials',BookOpen],
 ['FINANCE','Finance officer','Sample invoices, payments and receipts',Wallet],
 ['HR_MANAGER','HR officer','Staff records and attendance',Users],
 ['INVENTORY_MANAGER','Inventory manager','School supplies and stock movements',Boxes],
 ['AUDITOR','Auditor','Review records and management reports',FileBarChart],
 ['STUDENT','Student','Classes, results and learning materials',GraduationCap],
 ['PARENT','Parent / guardian','Linked learner information and fees',UserRound],
] as const;
const store=createDemoStore();let activeRole='';window.fetch=(input,init)=>store.handle(input,init,activeRole);
export default function DemoApp(){
 const [account,setAccount]=useState<SchoolAccount|null>(null);
 useEffect(()=>{const disable=()=>document.querySelectorAll<HTMLInputElement>('input[type=file]').forEach(el=>{el.disabled=true;el.title='File uploads are disabled in this demo.'});const observer=new MutationObserver(disable);observer.observe(document.body,{childList:true,subtree:true});disable();return()=>observer.disconnect();},[]);
 const enter=(role:string,title:string)=>{activeRole=role;setAccount({id:'demo-'+role,schoolId:'demo-school',schoolName:'TOTAG Demonstration Academy',email:role.toLowerCase()+'@example.invalid',fullName:'Demo '+title,roles:[role],permissions:rolePermissions[role]});};
 const exit=()=>{activeRole='';setAccount(null);};
 return <div className="min-h-screen bg-slate-50"><header className="sticky top-0 z-50 bg-emerald-950 px-5 py-3 text-white"><div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold tracking-widest text-emerald-200">TOTAG IT SERVICES</p><h1 className="text-lg font-extrabold">TOTAG EduERP · Interactive demonstration</h1></div><div className="flex items-center gap-3"><span className="rounded-full bg-amber-300 px-3 py-1 text-xs font-bold text-amber-950">FICTIONAL DATA ONLY</span>{account&&<button className="rounded-lg border border-white/50 px-3 py-2 text-xs font-bold" onClick={exit}>Switch role</button>}<button onClick={()=>window.location.reload()} className="rounded-lg border border-white/50 px-3 py-2 text-xs font-bold">Reset demo</button></div></div></header>
 <div className="bg-amber-50 px-5 py-3 text-center text-sm font-medium text-amber-950"><ShieldCheck className="mr-2 inline h-4 w-4"/> All records and transactions are simulated. Do not enter personal data. No changes reach a real school.</div>
 {account?<OperationsWorkspace key={account.id} account={account} csrfToken="demo-local-only" busy={false} error="" onSignOut={exit} onPasswordChanged={()=>{}}/>:<main className="mx-auto max-w-7xl px-5 py-10 md:px-10"><section className="mb-9 rounded-3xl bg-gradient-to-br from-emerald-950 to-emerald-700 p-7 text-white md:p-12"><p className="text-sm font-bold uppercase tracking-widest text-emerald-200">Explore the RIA-based school solution</p><h2 className="mt-3 max-w-3xl text-4xl font-extrabold tracking-tight md:text-5xl">Discover a smarter way to run your school.</h2><p className="mt-4 max-w-2xl text-lg text-emerald-100">Choose a role to explore the real school management screens using fictional demonstration records. No password or registration is needed.</p></section><h2 className="text-2xl font-extrabold">Choose a demo role</h2><p className="mt-2 text-slate-600">Try supported actions, then switch roles to see how sample records flow between school users.</p><div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{roles.map(([key,title,description,Icon])=><button key={key} onClick={()=>enter(key,title)} className="flex min-h-36 items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-emerald-600 hover:shadow-md"><span className="rounded-xl bg-emerald-100 p-3 text-emerald-800"><Icon className="h-6 w-6"/></span><span className="flex-1"><b className="block text-lg">{title}</b><span className="mt-1 block text-sm text-slate-600">{description}</span><span className="mt-3 flex items-center gap-2 text-sm font-bold text-emerald-700">Explore role <ArrowRight className="h-4 w-4"/></span></span></button>)}</div><section className="mt-8 rounded-2xl border bg-white p-6"><h3 className="text-lg font-bold">Interested in EduERP for your institution?</h3><p className="mt-2 text-slate-600">Request an implementation consultation. The demo disables live payments, SMS, uploads and real account provisioning.</p><a className="mt-4 inline-block rounded-lg bg-emerald-800 px-5 py-3 text-sm font-bold text-white" href="mailto:tis@totaggroup.com?subject=TOTAG%20EduERP%20school%20consultation">Request a school consultation</a></section></main>}</div>;
}
