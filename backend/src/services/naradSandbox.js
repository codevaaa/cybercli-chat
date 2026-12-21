import {readFile} from 'node:fs/promises'
import {Sandbox} from '@e2b/code-interpreter'

// No CDP port, cookies, local Playwright or shared profile on the API server.
// The only channel into the VM is the authenticated E2B command stream.
export async function startBrowser(){
  if(!process.env.E2B_API_KEY?.trim())throw Error('Browser unavailable')
  const vm=await Sandbox.create({
    apiKey:process.env.E2B_API_KEY.trim(),
    timeoutMs:600000,secure:true,
    network:{allowPublicTraffic:false,denyOut:[
      '0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
      '172.16.0.0/12','192.168.0.0/16','198.18.0.0/15','224.0.0.0/4','240.0.0.0/4',
    ]},
  })
  let pending,closed=false,buffer=''
  function end(){
    if(closed)return
    closed=true
    pending?.reject(Error('Session closed'))
    void vm.kill().catch(()=>{})
  }
  function receive(ms){
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(end,ms)
      pending={
        resolve(data){clearTimeout(timeout);pending=null;resolve(data)},
        reject(err){clearTimeout(timeout);pending=null;reject(err)},
      }
    })
  }
  function output(data){
    if(!pending)return
    buffer+=data
    if(buffer.length>2500000)return end()
    if(!buffer.includes('\n'))return
    const line=buffer.trim()
    buffer=''
    try {pending.resolve(line==='ready'?line:JSON.parse(line))}
    catch {end()}
  }
  let phase='write'
  try {
    await vm.files.write('/tmp/narad.mjs',await readFile(new URL('./naradWorker.mjs',import.meta.url),'utf8'))
    // Fixed, versioned packages. Run without install scripts or application secrets.
    phase='dependencies'
    await vm.commands.run('npm install --prefix /tmp --ignore-scripts --no-audit --no-fund --fetch-retries=1 node-linux-x64@22.22.0 playwright-core@1.63.0 @sparticuz/chromium@153.0.0',{timeoutMs:45000})
    phase='launch'
    const ready=receive(20000)
    ready.catch(()=>{})
    const child=await vm.commands.run('/tmp/node_modules/node-linux-x64/bin/node /tmp/narad.mjs',{
      background:true,stdin:true,retainOutput:false,onStdout:output,timeoutMs:600000,
    })
    void child.wait().then(end,end)
    if(await ready!=='ready')throw Error('Browser startup failed')
    return {end,async drive(action){
      if(closed || pending)throw Error('Session unavailable')
      const result=receive(16000)
      void child.sendStdin(JSON.stringify(action)+'\n').catch(end)
      return result
    }}
  }catch{
    end()
    console.warn('[Narad] Browser setup failed during '+phase)
    throw Error('Browser unavailable')
  }
}
