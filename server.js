import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import cron from 'node-cron';
import fetch from 'node-fetch';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { v4 as uuidv4 } from 'uuid';

dotenv.config();
const app = express();
app.use(express.json());
app.use(cors({ origin: process.env.CORS_ORIGIN === '*' ? true : process.env.CORS_ORIGIN }));

const ROTATE_SECONDS = parseInt(process.env.ROTATE_SECONDS || '600', 10);
const PORT = process.env.PORT || 8080;
let proxies = (process.env.PROXY_LIST || '').split(',').map(s=>s.trim()).filter(Boolean);
const sessions = new Map();
const nowTs = () => Math.floor(Date.now()/1000);
const nextTs = () => nowTs() + ROTATE_SECONDS;
const agentFor = (i)=> proxies.length ? new HttpsProxyAgent(proxies[i % proxies.length]) : undefined;

async function ip(agent){
  try{ const r=await fetch('https://api.ipify.org?format=json',{agent, timeout:8000}); const j=await r.json(); return j.ip||null; }catch{ return null; }
}
async function geo(ipAddr, agent){
  if(!ipAddr) return null;
  try{ const r=await fetch(`https://ipapi.co/${ipAddr}/json/`,{agent, timeout:8000}); const j=await r.json();
    return { ip: ipAddr, country:j.country_name||null, country_code:j.country||null, city:j.city||null, org:j.org||null };
  }catch{ return { ip: ipAddr };}
}

app.post('/api/connect',(req,res)=>{
  const id = uuidv4();
  sessions.set(id,{ idx:0, next: nextTs() });
  res.json({ sessionId:id, rotateSeconds:ROTATE_SECONDS, proxiesConfigured:proxies.length });
});
app.post('/api/disconnect',(req,res)=>{ const {sessionId}=req.body||{}; if(sessionId) sessions.delete(sessionId); res.json({ok:true}); });
app.post('/api/rotate',(req,res)=>{ const {sessionId}=req.body||{}; const s=sessions.get(sessionId); if(!s) return res.status(404).json({error:'session_not_found'}); s.idx++; s.next=nextTs(); res.json({ok:true}); });
app.get('/api/status', async (req,res)=>{
  const s=sessions.get(req.query.sessionId); if(!s) return res.status(404).json({error:'session_not_found'});
  const ag=agentFor(s.idx); const ipAddr=await ip(ag); const g=await geo(ipAddr,ag); res.json({remainingSeconds:Math.max(0,s.next-nowTs()), ipInfo:g, usingProxy:!!ag, totalProxies:proxies.length});
});

cron.schedule('*/5 * * * * *', ()=>{ const t=nowTs(); for(const s of sessions.values()){ if(t>=s.next){ s.idx++; s.next=nextTs(); } } });
app.get('/',(_,res)=>res.send('PhantomIP backend ok'));
app.listen(PORT, ()=>console.log('PhantomIP backend on', PORT));
