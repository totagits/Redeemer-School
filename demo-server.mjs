import express from 'express';import path from 'node:path';
const app=express();app.disable('x-powered-by');
app.use((req,res,next)=>{res.set('Content-Security-Policy',"default-src 'self'; connect-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'");res.set('X-Content-Type-Options','nosniff');res.set('Referrer-Policy','no-referrer');res.set('Cache-Control','no-store');next();});
app.get(['/api/health/live','/api/health/ready'],(_req,res)=>res.json({status:'ready',mode:'isolated-demo',database:false}));
app.use('/api',(_req,res)=>res.status(403).json({error:'No production APIs exist in this demo.'}));
app.use(express.static(path.resolve('dist'),{index:false}));app.get('*',(_req,res)=>res.sendFile(path.resolve('dist/index.html')));
app.listen(Number(process.env.PORT||3000),'0.0.0.0');
