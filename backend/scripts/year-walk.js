/**
 * Walks one school through a whole academic year, against the running API.
 *
 *   npm run year-walk              → build a school, walk the year, purge it
 *   npm run year-walk -- --keep    → leave the school behind to poke at
 *
 * The unit tests cover each endpoint on its own and the scale probe covers
 * how fast they are. Neither says whether the pieces still agree with each
 * other after a year of use, which is the question a school actually has:
 * does the mark a teacher corrected in October show up once on the card in
 * March, is the challan a family settled in two instalments still settled
 * after the class is promoted, does last year's record survive the move.
 *
 * It was written after a run that changed admissions, marks, fees and
 * promotion in one go — every one of them separately correct, and none of
 * them proven to add up together.
 *
 * It needs the API running on PORT (default 5001) and the superadmin seed.
 * The school it creates is its own and it touches nothing else.
 *
 * Exits non-zero if any check fails, so CI can run it.
 */
const BASE = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 5001}`;
const KEEP = process.argv.includes("--keep");
const ST = Date.now();
const j=async(m,p,b,t)=>{const r=await fetch(BASE+p,{method:m,headers:{"Content-Type":"application/json",...(t?{Authorization:`Bearer ${t}`}:{})},...(b?{body:JSON.stringify(b)}:{})});const d=await r.json().catch(()=>null);return{status:r.status,data:d?.data,message:d?.message,errors:d?.errors};};
const login=async(e,p)=>(await j("POST","/api/auth/login",{email:e,password:p})).data?.accessToken;
const em=n=>`qa.yr.${n}.${ST}@example.invalid`; const PW=`QaYr${String(ST).slice(-6)}!x`;
const ok=(c,msg)=>console.log(`   ${c?"✓":"✗ FAILED —"} ${msg}`);
let bad=0; const must=(c,msg)=>{if(!c)bad+=1;ok(c,msg);};

console.log("── 1. a school signs up and is activated ──");
await j("POST","/api/auth/signup",{name:`Year School ${ST}`,city:"Lahore",phone:"03001234567",email:em("school"),planId:"growth",studentLimit:60,adminName:"Principal Sahib",adminEmail:em("head"),adminPassword:PW});
const sa=await login("sa@educonnect.io","super123");
const inst=(await j("GET","/api/institutes?limit=200",null,sa)).data.find(i=>i.name===`Year School ${ST}`);
await j("PATCH",`/api/institutes/${inst.id}/status`,{status:"ACTIVE"},sa);
const ad=await login(em("head"),PW);
must(!!ad,"the principal can sign in");
const info=(await j("GET","/api/institutes/me/session",null,ad)).data;
const CUR=info.current.name;
console.log(`   session ${CUR}`);

console.log("\n── 2. two classes, two subjects, one teacher ──");
for(const sec of ["A","B"]) await j("POST","/api/classes",{name:"Grade 7",section:sec,academicYear:CUR},ad);
await j("POST","/api/classes",{name:"Grade 8",section:"A",academicYear:CUR},ad);
const t=(await j("POST","/api/teachers",{name:"Miss Ayesha",email:em("teacher"),password:PW,subjects:["Mathematics"]},ad)).data;
const maths=(await j("POST","/api/subjects",{name:"Mathematics",grade:"Grade 7",code:`M${String(ST).slice(-5)}`,teacherId:t.id},ad)).data;
const urdu =(await j("POST","/api/subjects",{name:"Urdu",grade:"Grade 7",code:`U${String(ST).slice(-5)}`,teacherId:t.id},ad)).data;
must(!!maths?.id&&!!urdu?.id,"both subjects exist");

console.log("\n── 3. twenty children admitted ──");
const kids=[];
for(let i=0;i<20;i+=1){
  const sec=i<10?"A":"B";
  const r=await j("POST","/api/students",{name:`Pupil ${String(i+1).padStart(2,"0")}`,grade:"Grade 7",section:sec,
    rollNo:`Y-${ST}-${i}`,guardianName:`Guardian ${i}`,guardianEmail:em(`g${i}`),guardianRelation:"Father",
    subjectIds:[maths.id,urdu.id]},ad);
  if(r.data) kids.push(r.data);
}
must(kids.length===20,`20 admitted (got ${kids.length})`);
must(new Set(kids.map(k=>k.code)).size===20,"every child has their own code");

console.log("\n── 4. a fortnight of registers ──");
const secA=kids.filter(k=>k.section==="A");
let present=0, absent=0;
for(let d=0;d<10;d+=1){
  const date=`2026-09-${String(d+1).padStart(2,"0")}`;
  const records=secA.map((k,i)=>({studentId:k.id,status:(d===3&&i<2)?"ABSENT":"PRESENT"}));
  const r=await j("POST","/api/attendance/bulk",{date,records},ad);
  if(r.status===201){present+=records.filter(x=>x.status==="PRESENT").length;absent+=records.filter(x=>x.status==="ABSENT").length;}
}
must(present===98&&absent===2,`98 present, 2 absent marked (got ${present}/${absent})`);

console.log("\n── 5. marks for two terms, with one correction ──");
const tl=(await j("GET",`/api/institutes/me/sessions/${info.current.id}/terms`,null,ad)).data;
const terms=(Array.isArray(tl)?tl:tl?.terms??[]);
must(terms.length>=2,`the year has terms (${terms.map(x=>x.name).join(", ")})`);
const sheet=(subjectId,term,title,score,day)=>j("POST","/api/assessments/bulk",
  {subjectId,title,type:"EXAM",term,total:100,takenOn:day,results:kids.map((k,i)=>({studentId:k.id,obtained:score+i}))},ad);
await sheet(maths.id,terms[0].name,"First Term Exam",55,"2026-10-15");
await sheet(urdu.id ,terms[0].name,"First Term Exam",60,"2026-10-16");
const redo=await sheet(maths.id,terms[0].name,"First Term Exam",65,"2026-10-15");
must(redo.data?.updated===20&&redo.data?.recorded===0,`re-entering the same sheet corrected all 20 (recorded ${redo.data?.recorded}, updated ${redo.data?.updated})`);
await sheet(maths.id,terms[1].name,"Mid Term Exam",70,"2027-01-20");

console.log("\n── 6. the challans, and a family who pays in two goes ──");
const gen=await j("POST","/api/fees/generate",{period:"2026-10",items:[{head:"TUITION",amount:8000},{head:"TRANSPORT",amount:2000}],dueDay:10},ad);
must(gen.data?.created===20,`20 challans raised (got ${gen.data?.created})`);
const inv=(await j("GET","/api/fees?period=2026-10&limit=50",null,ad)).data.find(x=>x.studentId===kids[0].id);
await j("POST",`/api/fees/${inv.id}/pay`,{paidAmount:4000,method:"Cash"},ad);
const part=(await j("GET",`/api/fees/${inv.id}`,null,ad)).data;
must(part.paidAmount===4000&&part.status!=="PAID",`half paid stays unsettled (${part.paidAmount}, ${part.status})`);
await j("POST",`/api/fees/${inv.id}/pay`,{paidAmount:6000,method:"Cash"},ad);
const whole=(await j("GET",`/api/fees/${inv.id}`,null,ad)).data;
must(whole.paidAmount===10000&&whole.status==="PAID",`the rest settles it (${whole.paidAmount}, ${whole.status})`);

console.log("\n── 7. the result card a parent would read ──");
const card=(await j("GET",`/api/students/${kids[0].id}/report`,null,ad)).data;
const subs=card?.subjects??[];
const mathsRow=subs.find(s=>s.name==="Mathematics");
const marks=(mathsRow?.assessments??[]).filter(a=>a.title==="First Term Exam");
must(marks.length===1,`the corrected paper appears once, not twice (got ${marks.length})`);
must(marks[0]?.obtained===65,`and holds the corrected mark (got ${marks[0]?.obtained})`);
must(typeof card?.average==="number",`the card carries an average (${card?.average})`);
const att=card?.attendance;
must(!!att,`and an attendance summary (${att?.present??"?"} present of ${att?.total??"?"})`);

console.log("\n── 8. the year ends: the class moves up ──");
const NEXT=`${Number(CUR.slice(0,4))+1}-${String(Number(CUR.slice(0,4))+2).slice(2)}`;
const up=await j("POST","/api/students/promote",{fromGrade:"Grade 7",fromSection:"A",toGrade:"Grade 8",toSection:"A",toSession:NEXT,outcome:"PROMOTED"},ad);
must(up.status===200,`Grade 7 A promoted into ${NEXT} — ${up.message}`);
const after=(await j("GET","/api/students?limit=50",null,ad)).data??[];
const g8=after.filter(s=>s.grade==="Grade 8"&&s.section==="A").length;
must(g8===10,`10 children now in Grade 8 A (got ${g8})`);

console.log("\n── 9. last year's record survived the move ──");
const card2=(await j("GET",`/api/students/${kids[0].id}/report`,null,ad)).data;
const stillThere=(card2?.subjects??[]).some(s=>(s.assessments??[]).length>0);
must(stillThere,"the promoted child still has last year's marks on file");
const paid=(await j("GET",`/api/fees/${inv.id}`,null,ad)).data;
must(paid?.paidAmount===10000,"and their settled challan is untouched");

if (KEEP) {
  console.log(`\nSchool kept: ${inst.id}`);
} else {
  const { prismaRaw } = await import("../src/config/prisma.js");
  await prismaRaw.institute.delete({ where: { id: inst.id } }).catch(() => {});
  await prismaRaw.user.deleteMany({ where: { email: { contains: `.${ST}@example.invalid` } } }).catch(() => {});
  await prismaRaw.$disconnect();
  console.log("\nSchool purged. Nothing left behind.");
}

console.log(bad ? `\n✗ ${bad} check(s) failed` : "\n✓ every check passed");
process.exit(bad ? 1 : 0);
