const fs=require('fs');const j=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
j.forEach((it,i)=>{console.log(`[${i}] type=${it.type} role=${it.role} keys=${Object.keys(it).join(',')}`);
 if(it.tools){for(const ns of it.tools){console.log(' NS',ns.type,ns.name,(ns.tools||[]).length);for(const t of ns.tools||[])console.log('   -',t.type,t.name,(t.description||'').length)}}
 else if(Array.isArray(it.content)){for(const c of it.content)console.log('   c:',c.type,String(c.text||'').length)}
});
