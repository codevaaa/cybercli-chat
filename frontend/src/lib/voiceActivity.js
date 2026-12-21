// 16 kHz mono, 40 ms frames. Track the room while quiet. Require changes in
// energy or zero-crossing rate before accepting an onset, especially during TTS.
export function voiceActivity() {
  let floor=0.003, hold=0, burst=[], recent=-Infinity
  function reset(){hold=0;burst=[];recent=-Infinity}
  function push(frame,speaking,now){
    const pcm=new Int16Array(frame)
    let power=0, crossings=0
    for(let i=0;i<pcm.length;i++){
      power+=pcm[i]*pcm[i]
      if(i && (pcm[i]<0)!==(pcm[i-1]<0))crossings++
    }
    const rms=Math.sqrt(power/pcm.length)/32768
    const threshold=Math.max(speaking?0.028:0.011,floor*(speaking?3.5:2.6))
    const candidate=rms>threshold && crossings>=5 && crossings<260
    if(!hold && !candidate && !speaking)floor=0.95*floor+0.05*Math.min(0.018,rms)
    if(candidate){
      burst.push({rms,crossings})
      if(burst.length>3)burst.shift()
    }else burst=[]
    const varying=burst.length===3 && burst.some(x=>
      Math.abs(x.rms-rms)>rms*0.10 || Math.abs(x.crossings-crossings)>6)
    const start=varying && !hold
    if(varying || (candidate && hold && now-recent<360)){
      hold=5
      if(varying)recent=now
    }else if(hold)hold--
    return {start,active:hold>0}
  }
  return {push,reset,active:()=>hold>0,accepts:now=>now-recent<3200}
}
