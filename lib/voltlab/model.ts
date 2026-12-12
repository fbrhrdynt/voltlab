import {z} from 'zod';
import {getDef,catalog} from './catalog';
import {LadderWorkspaceSchema} from './ladder';
export const ComponentSchema=z.object({id:z.string().min(1).max(100),definitionId:z.string().refine(id=>catalog.some(d=>d.id===id)),instanceName:z.string().max(60),x:z.number().finite().min(-10000).max(10000),y:z.number().finite().min(-10000).max(10000),rotation:z.number().finite(),properties:z.record(z.string(),z.union([z.string(),z.number().finite(),z.boolean()])),state:z.record(z.string(),z.union([z.string(),z.number().finite(),z.boolean()]))});
const endpoint=z.object({componentId:z.string(),terminalId:z.string()});
export const CircuitSchema=z.object({id:z.string().min(1).max(100),name:z.string().min(1).max(100),components:z.array(ComponentSchema).max(300),wires:z.array(z.object({id:z.string(),from:endpoint,to:endpoint,properties:z.object({color:z.string().max(30).optional(),conductorSize:z.number().positive().optional(),label:z.string().max(80).optional(),routeX:z.number().finite().min(-10000).max(10000).optional()})})).max(2000),ladder:LadderWorkspaceSchema.optional()}).superRefine((c,ctx)=>{const ids=new Set(c.components.map(x=>x.id));if(ids.size!==c.components.length)ctx.addIssue({code:'custom',message:'Component IDs must be unique'});if(new Set(c.wires.map(w=>w.id)).size!==c.wires.length)ctx.addIssue({code:'custom',message:'Wire IDs must be unique'});for(const w of c.wires)for(const e of [w.from,w.to]){const n=c.components.find(n=>n.id===e.componentId);if(!n||!getDef(n.definitionId).terminals.includes(e.terminalId))ctx.addIssue({code:'custom',message:'Wire references invalid terminal'});}});
export type Circuit=z.infer<typeof CircuitSchema>;
export type Comp=Circuit['components'][number];
export type Endpoint=Circuit['wires'][number]['from'];
export const key=(e:Endpoint)=>`${e.componentId}:${e.terminalId}`;
export function component(id:string,definitionId:string,x:number,y:number,name?:string):Comp{const d=getDef(definitionId);return {id,definitionId,instanceName:name||d.prefix+'1',x,y,rotation:0,properties:{voltage:d.voltage,resistance:d.resistance||1000,current:d.current||6,dc:!!d.dc,...(d.defaults||{})},state:{closed:true,pressed:false,energized:false,tripped:false}};}
export function wire(c:Circuit,from:string,to:string,color='#3890da'){const parse=(s:string)=>{const p=s.lastIndexOf(':');return {componentId:s.slice(0,p),terminalId:s.slice(p+1)}};c.wires.push({id:'w'+(c.wires.length+1),from:parse(from),to:parse(to),properties:{color,conductorSize:1.5}});}
export const templateNames:Record<string,string>={dc:'Rangkaian lampu · 24 VDC',ac:'Lampu AC · 230 V',holding:'START / STOP · self holding',dol:'DOL motor starter',timer:'Timer TON · lampu tertunda',sensor:'Sensor proximity → relay → lampu',reversing:'Forward / reverse dengan interlock',stardelta:'Star-delta starter dengan timer',plc:'PLC · START/STOP ladder'};
export function template(type='dc'):Circuit{
 if(type in extraTemplates)return extraTemplates[type]();
 const c:Circuit={id:crypto.randomUUID(),name:templateNames[type]||templateNames.dc,components:[],wires:[]};
 if(type==='empty'){c.name='Rangkaian baru';return c;}
 if(type==='dc'||type==='ac'){
  c.components=[component('ps',type==='ac'?'ac':'supply',100,120,'PS1'),component('s','switch',400,120,'S1'),component('h',type==='ac'?'lampac':'lamp',690,300,'H1')];
  wire(c,`ps:${type==='ac'?'L':'+'}`,'s:1','#e46661');wire(c,'s:2',`h:${type==='ac'?'L':'+'}`,'#e46661');wire(c,`h:${type==='ac'?'N':'−'}`,`ps:${type==='ac'?'N':'−'}`);return c;
 }
 c.components=[component('ps','supply',80,320,'PS1'),component('stop','stop',320,320,'PB1 · STOP'),component('start','start',570,270,'PB2 · START'),component('k','contactor',840,320,'K1'),component('h','lamp',1150,490,'H1')];
 wire(c,'ps:+','stop:21','#e46661');wire(c,'stop:22','start:13','#e46661');wire(c,'start:14','k:A1','#e46661');wire(c,'k:A2','ps:−');wire(c,'stop:22','k:13','#e46661');wire(c,'k:14','k:A1','#e46661');wire(c,'k:14','h:+','#e46661');wire(c,'h:−','ps:−');
 if(type==='dol'){
 c.components.push(component('ac','three',80,35,'AC1'),component('q','mcb3',320,35,'QF1'),component('ol','overload',1150,50,'OL1'),component('m','motor',1420,50,'M1'));
 for(let i=1;i<=3;i++){wire(c,`ac:L${i}`,`q:L${i}`,['#b36a36','#303c50','#929da8'][i-1]);wire(c,`q:T${i}`,`k:L${i}`);wire(c,`k:T${i}`,`ol:L${i}`);wire(c,`ol:T${i}`,`m:${['U','V','W'][i-1]}`);}
 c.wires=c.wires.filter(w=>!(w.from.componentId==='ps'&&w.from.terminalId==='+'&&w.to.componentId==='stop'));
 wire(c,'ps:+','ol:95','#e46661');wire(c,'ol:96','stop:21','#e46661');wire(c,'ac:PE','m:PE','#72a559');
 }
 return c;
}

const RED='#d84a3f',DBLUE='#1d3f8f',BROWN='#8b5a2b',BLACK='#1f2328',GREY='#8a9299',GNYE='gnye';
const named=(c:Circuit,id:string,def:string,x:number,y:number,name:string,props:Record<string,string|number|boolean>={})=>{const n=component(id,def,x,y,name);Object.assign(n.properties,props);c.components.push(n);return n;};
const base=(type:string):Circuit=>({id:crypto.randomUUID(),name:templateNames[type],components:[],wires:[]});
const extraTemplates:Record<string,()=>Circuit>={
 timer(){const c=base('timer');named(c,'ps','supply',80,300,'PS1');named(c,'s','switch',330,300,'S1').state.closed=false;named(c,'kt','timer',600,300,'KT1',{mode:'TON',delay:3});named(c,'h','lamp',900,300,'H1',{lampColor:'yellow'});
  wire(c,'ps:+','s:1',RED);wire(c,'s:2','kt:A1',RED);wire(c,'kt:A2','ps:−',DBLUE);wire(c,'s:2','kt:15',RED);wire(c,'kt:18','h:+',RED);wire(c,'h:−','ps:−',DBLUE);return c;},
 sensor(){const c=base('sensor');named(c,'ps','supply',80,300,'PS1');named(c,'b','sensor-inductive',360,120,'B1');named(c,'k','relay',640,300,'K1');named(c,'kc','contact-no',900,140,'K1.1',{link:'K1'});named(c,'h','lamp',1150,300,'H1',{lampColor:'blue'});
  wire(c,'ps:+','b:BN',RED);wire(c,'b:BU','ps:−',DBLUE);wire(c,'b:BK','k:A1',RED);wire(c,'k:A2','ps:−',DBLUE);wire(c,'ps:+','kc:13',RED);wire(c,'kc:14','h:+',RED);wire(c,'h:−','ps:−',DBLUE);return c;},
 reversing(){const c=base('reversing');
  named(c,'ac','three',80,40,'AC1');named(c,'q','mcb3',330,40,'QF1');named(c,'kf','contactor',600,40,'KM1');named(c,'kr','contactor',600,330,'KM2');named(c,'ol','overload',900,40,'OL1');named(c,'m','motor',1180,40,'M1');
  named(c,'ps','supply',80,620,'PS1');named(c,'stop','stop',330,620,'S0 · STOP');
  return reversingWire(c);},
 stardelta(){const c=base('stardelta');
  named(c,'ac','three',80,40,'AC1');named(c,'q','mcb3',330,40,'QF1');named(c,'km1','contactor',600,40,'KM1');named(c,'ol','overload',880,40,'OL1');named(c,'m','motor6',1180,40,'M1');named(c,'km2','contactor',880,360,'KM2');named(c,'km3','contactor',1180,400,'KM3');
  named(c,'ps','supply',80,720,'PS1');named(c,'stop','stop',330,720,'S0 · STOP');named(c,'start','start',330,920,'S1 · START');named(c,'kt','timer',600,720,'KT1',{mode:'TON',delay:5});
  named(c,'c3','contact-nc',880,760,'KM2.1',{link:'KM2'});named(c,'c2','contact-nc',1180,760,'KM3.1',{link:'KM3'});
  const ph=[BROWN,BLACK,GREY];
  for(let i=1;i<=3;i++){wire(c,`ac:L${i}`,`q:L${i}`,ph[i-1]);wire(c,`q:T${i}`,`km1:L${i}`,ph[i-1]);wire(c,`km1:T${i}`,`ol:L${i}`,ph[i-1]);wire(c,`ol:T${i}`,`m:${['U1','V1','W1'][i-1]}`,ph[i-1]);}
  // Delta: KM2 closes W2-L1, U2-L2, V2-L3 so each winding sees line voltage.
  wire(c,'ol:T1','km2:L1',BROWN);wire(c,'ol:T2','km2:L2',BLACK);wire(c,'ol:T3','km2:L3',GREY);wire(c,'km2:T1','m:W2',BROWN);wire(c,'km2:T2','m:U2',BLACK);wire(c,'km2:T3','m:V2',GREY);
  // Star: KM3 bridges U2, V2 and W2 into the star point.
  wire(c,'m:U2','km3:L1',BLACK);wire(c,'m:V2','km3:L2',GREY);wire(c,'m:W2','km3:L3',BROWN);wire(c,'km3:T1','km3:T2',BLACK);wire(c,'km3:T2','km3:T3',BLACK);
  wire(c,'ac:PE','m:PE',GNYE);
  wire(c,'ps:+','ol:95',RED);wire(c,'ol:96','stop:21',RED);wire(c,'stop:22','start:13',RED);wire(c,'start:14','km1:A1',RED);wire(c,'stop:22','km1:13',RED);wire(c,'km1:14','km1:A1',RED);wire(c,'km1:A2','ps:−',DBLUE);
  wire(c,'km1:14','kt:A1',RED);wire(c,'kt:A2','ps:−',DBLUE);
  wire(c,'km1:14','kt:15',RED);wire(c,'kt:16','c3:21',RED);wire(c,'c3:22','km3:A1',RED);wire(c,'km3:A2','ps:−',DBLUE);
  wire(c,'kt:18','c2:21',RED);wire(c,'c2:22','km2:A1',RED);wire(c,'km2:A2','ps:−',DBLUE);
  return c;},
 plc(){const c=base('plc');named(c,'ps','supply',80,320,'PS1');named(c,'start','start',360,80,'S1 · START');named(c,'stop','stop',360,300,'S2 · STOP');named(c,'plc','plc-logo',640,240,'LM1',{program:JSON.stringify(ladderStartStop)});named(c,'h1','lamp',1000,140,'H1',{lampColor:'green'});named(c,'h2','lamp',1000,380,'H2',{lampColor:'red'});
  wire(c,'ps:+','plc:L+',RED);wire(c,'plc:M','ps:−',DBLUE);wire(c,'ps:+','start:13',RED);wire(c,'start:14','plc:I1',RED);wire(c,'ps:+','stop:21',RED);wire(c,'stop:22','plc:I2',RED);
  wire(c,'plc:Q1','h1:+',RED);wire(c,'h1:−','ps:−',DBLUE);wire(c,'plc:Q3','h2:+',RED);wire(c,'h2:−','ps:−',DBLUE);return c;},
};
/** STOP is wired NC, so I2 reads 1 while healthy: the program uses I2 as a NO contact (fail-safe). */
const ladderStartStop={rungs:[
 {id:'p1',comment:'Q1 self-holding, STOP wired NC',branches:[[{kind:'NO',ref:'I1'},{kind:'NO',ref:'I2'}],[{kind:'NO',ref:'Q1'},{kind:'NO',ref:'I2'}]],output:{kind:'COIL',ref:'Q1'}},
 {id:'p2',comment:'Stopped indicator',branches:[[{kind:'NC',ref:'Q1'}]],output:{kind:'COIL',ref:'Q3'}},
]};
function reversingWire(c:Circuit){
 c.components=c.components.filter(n=>n.id!=='sf');
 named(c,'sf','start',330,820,'S1 · FWD');named(c,'sr','start',330,1020,'S2 · REV');
 named(c,'ilr','contact-nc',880,820,'KM2.1',{link:'KM2'});named(c,'ilf','contact-nc',880,1020,'KM1.1',{link:'KM1'});
 for(let i=1;i<=3;i++){const col=[BROWN,BLACK,GREY][i-1];wire(c,`ac:L${i}`,`q:L${i}`,col);wire(c,`q:T${i}`,`kf:L${i}`,col);wire(c,`kf:T${i}`,`ol:L${i}`,col);}
 // Reverse contactor swaps L1 and L3.
 wire(c,'q:T1','kr:L1',BROWN);wire(c,'q:T2','kr:L2',BLACK);wire(c,'q:T3','kr:L3',GREY);wire(c,'kr:T1','ol:L3',GREY);wire(c,'kr:T2','ol:L2',BLACK);wire(c,'kr:T3','ol:L1',BROWN);
 wire(c,'ol:T1','m:U',BROWN);wire(c,'ol:T2','m:V',BLACK);wire(c,'ol:T3','m:W',GREY);wire(c,'ac:PE','m:PE',GNYE);
 wire(c,'ps:+','ol:95',RED);wire(c,'ol:96','stop:21',RED);
 wire(c,'stop:22','sf:13',RED);wire(c,'sf:14','ilr:21',RED);wire(c,'ilr:22','kf:A1',RED);wire(c,'kf:A2','ps:−',DBLUE);wire(c,'stop:22','kf:13',RED);wire(c,'kf:14','ilr:21',RED);
 wire(c,'stop:22','sr:13',RED);wire(c,'sr:14','ilf:21',RED);wire(c,'ilf:22','kr:A1',RED);wire(c,'kr:A2','ps:−',DBLUE);wire(c,'stop:22','kr:13',RED);wire(c,'kr:14','ilf:21',RED);
 return c;
}
