import {Atlas,Group,Paths} from './Atlas'

export default function AboutPage(){
  return <Atlas title="About Codeva" category="Company / Our work" path="/about" art="brain" summary="Codeva brings model choice into everyday work. Ask a question in chat, compare an answer in the playground or take a coding task into your local repository." actions={[['Explore the products','/features'],['Meet our team','/about#topic-0']]}>
    <Group id="topic-0" title="The people behind Codeva"><Paths items={[['Chandan Pandey','Founder and CEO · Product direction and the Codeva experience.'],['Rishab Thakur','Co-founder and CTO · Engineering and platform architecture.'],['Manish Kumar Singh','Cloud infrastructure, developer operations and frontend development.']]}/></Group>
    <Group id="topic-1" title="What matters in our tools"><Paths items={[['Visible choices','Check the available providers and what each health check actually measures.','/status'],['Control over context','Choose what to share, and learn how account and workspace data are handled.','/privacy-policy'],['Results you can check','Try a prompt and inspect the output before integrating it into a product.','/playground']]}/></Group>
    <Group id="topic-2" title="How the products fit together"><Paths items={[['Chat & voice','Explore an idea with text or speech.','/voice-chat'],['Codic','Bring a concrete task into a local coding workspace.','/codic'],['Developer API','Build a repeatable workflow around a request.','/api-reference']]}/></Group>
    <Group title="Work with us"><div className="at-actions"><a href="/careers">Careers ↗</a><a href="/contact">Contact the team ↗</a></div></Group>
  </Atlas>
}
