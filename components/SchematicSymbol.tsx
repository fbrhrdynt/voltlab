import React from 'react';
import {schematicLayout, SCH_W, SCH_PITCH, type Part, type Drive} from '../lib/voltlab/schematic';
import type {Definition} from '../lib/voltlab/catalog';

export type SymState = {on: boolean; closed: boolean; pressed: boolean; tripped: boolean; actuated: boolean; position: number; coil: boolean; contact: boolean; sensorNc: boolean; running: boolean; lamp?: string};
const lampFill: Record<string, string> = {green: '#2fbf71', red: '#e0483e', yellow: '#f2c230', blue: '#3b8fe0', white: '#eef2f5', orange: '#f08a24'};
const sensorLetter: Record<string, string> = {'pressure-switch': 'p', 'flow-switch': 'Q', 'float-switch': 'L', thermostat: 'ϑ'};
const X1 = 38, X2 = 110, MID = 74;

function active(drive: Drive | undefined, s: SymState) {
  switch (drive) {
    case 'closed': return s.closed;
    case 'pressed': return s.pressed;
    case 'tripped': return s.tripped;
    case 'okclosed': return s.closed && !s.tripped;
    case 'on': return s.on;
    case 'always': return true;
    case 'contact': return s.contact;
    case 'sensornc': return s.sensorNc;
    case 'actuated': return s.actuated;
    case 'pos0': return s.position === 0;
    case 'pos1': return s.position === 1;
    case 'pos2': return s.position === 2;
    default: return false;
  }
}
/** A contact is shown closed when its drive is active (NO) or inactive (NC). `contact`/`sensornc` already carry the final closed state. */
const isClosed = (p: Part, s: SymState) => { const a = active(p.drive, s); return p.drive === 'contact' || p.drive === 'sensornc' ? a : p.form === 'nc' ? !a : a; };

function Contact({p, s}: {p: Part; s: SymState}) {
  const y = p.y, closed = isClosed(p, s), live = closed && s.running;
  const tipX = closed ? X2 : 100, tipY = closed ? y : y - 13, pressed = s.pressed, deco = p.deco;
  return <g className={'sch-part ' + (live ? 'live' : '')}>
    <path d={`M${p.l ? 0 : 10} ${y}H${X1}M${X2} ${y}H${SCH_W}`}/>
    <circle cx={X1} cy={y} r="2.2" className="dot"/><circle cx={X2} cy={y} r="2.2" className="dot"/>
    <path d={`M${X1} ${y}L${tipX} ${tipY}`} className={'blade ' + (deco === 'main' ? 'heavy' : '')}/>
    {p.form === 'nc' && <path d={`M${X2 - 4} ${y - 10}V${y - 1}`}/>}
    {(deco === 'pb' || deco === 'estop' || deco === 'door') && <path d={`M${MID} ${y - 5}V${pressed ? y - 13 : y - 17}`} className="dash"/>}
    {deco === 'pb' && <path d={`M${MID - 8} ${pressed ? y - 13 : y - 17}H${MID + 8}`}/>}
    {deco === 'estop' && <path d={`M${MID - 10} ${y - 17}Q${MID} ${y - 30} ${MID + 10} ${y - 17}Z`}/>}
    {deco === 'door' && <path d={`M${MID - 8} ${y - 17}H${MID + 8}M${MID - 8} ${y - 17}V${y - 22}`}/>}
    {deco === 'switch' && <path d={`M${MID} ${y - 4}V${y - 14}L${MID + 9} ${y - 18}`}/>}
    {deco === 'breaker' && <path d={`M24 ${y - 4}L32 ${y + 4}M24 ${y + 4}L32 ${y - 4}`}/>}
    {deco === 'limit' && <><path d={`M${MID} ${y - 5}V${y - 14}`} className="dash"/><circle cx={MID} cy={y - 18} r="4"/></>}
    {deco === 'sel' && <path d={`M${MID} ${y - 4}V${y - 12}`} className="dash"/>}
  </g>;
}

function Changeover({p, s}: {p: Part; s: SymState}) {
  const y = p.y, y2 = p.y2!, to2 = active(p.drive, s), live = s.running && s.on;
  const letter = p.deco ? sensorLetter[p.deco] : undefined;
  return <g className={'sch-part ' + (live ? 'live' : '')}>
    <path d={`M0 ${y}H${X1}M${X2} ${y}H${SCH_W}M${X2} ${y2}H${SCH_W}`}/>
    <circle cx={X1} cy={y} r="2.2" className="dot"/><circle cx={X2} cy={y} r="2.2" className="dot"/><circle cx={X2} cy={y2} r="2.2" className="dot"/>
    <path d={`M${X1} ${y}L${X2} ${to2 ? y2 : y}`} className="blade"/>
    {p.deco && p.deco !== 'on' && <path d={`M${MID} ${y - 5}V${y - 14}`} className="dash"/>}
    {letter && <text x={MID} y={y - 17} className="sch-text">{letter}</text>}
  </g>;
}

function Part1({p, s}: {p: Part; s: SymState}) {
  const y = p.y, n = p.n || 1;
  switch (p.kind) {
    case 'contact': return <Contact p={p} s={s}/>;
    case 'changeover': return <Changeover p={p} s={s}/>;
    case 'dc': return <g className="sch-part"><path d={`M0 ${y}H62M86 ${y}H${SCH_W}`}/><path d={`M62 ${y - 10}V${y + 10}M70 ${y - 5}V${y + 5}M78 ${y - 10}V${y + 10}M86 ${y - 5}V${y + 5}`} className="heavy"/><text x="52" y={y - 8} className="sch-text">+</text></g>;
    case 'source': {
      const cy = y + ((n - 1) * SCH_PITCH) / 2;
      return <g className={'sch-part ' + (s.running ? 'live' : '')}><circle cx="30" cy={cy} r="18"/><text x="30" y={cy + 5} className="sch-text big">{p.text}</text><path d={`M48 ${cy}H62M62 ${y}V${y + (n - 1) * SCH_PITCH}`}/>{Array.from({length: n}, (_, i) => <path key={i} d={`M62 ${y + i * SCH_PITCH}H${SCH_W}`}/>)}</g>;
    }
    case 'olpole': return <g className="sch-part"><path d={`M0 ${y}H48M100 ${y}H${SCH_W}`}/><rect x="48" y={y - 6} width="52" height="12"/><path d={`M56 ${y + 3}l6 -6l6 6l6 -6l6 6l6 -6`}/></g>;
    case 'fuse': return <g className={'sch-part ' + (s.tripped ? '' : s.running ? 'live' : '')}><path d={`M0 ${y}H48M100 ${y}H${SCH_W}`}/><rect x="48" y={y - 6} width="52" height="12"/>{!s.tripped && <path d={`M48 ${y}H100`}/>}</g>;
    case 'coil': {
      const on = p.deco === 'timer' ? s.coil : s.on;
      return <g className={'sch-part ' + (on && s.running ? 'live' : '')}>
        <path d={`M0 ${y}H46M102 ${y}H${SCH_W}`}/>
        <rect x="46" y={y - 9} width="56" height="18" className={'body ' + (on && s.running ? 'on' : '')}/>
        {p.deco === 'timer' && <path d={`M${MID - 7} ${y - 5}H${MID + 7}L${MID} ${y}ZM${MID - 7} ${y + 5}H${MID + 7}L${MID} ${y}Z`}/>}
        {p.deco === 'Y' && <text x={MID} y={y + 4} className="sch-text">Y</text>}
        {p.deco === 'lock' && <text x={MID} y={y + 4} className="sch-text">LK</text>}
      </g>;
    }
    case 'lamp': {
      const on = s.on, fill = on ? lampFill[s.lamp || 'green'] || lampFill.green : 'transparent';
      return <g className={'sch-part ' + (on ? 'live' : '')}><path d={`M0 ${y}H63M85 ${y}H${SCH_W}`}/><circle cx={MID} cy={y} r="11" fill={fill} fillOpacity={on ? 0.55 : 0}/>
        {p.deco === 'BZ' ? <text x={MID} y={y + 3} className="sch-text small">BZ</text> : <path d={`M${MID - 8} ${y - 8}l16 16M${MID + 8} ${y - 8}l-16 16`}/>}</g>;
    }
    case 'led': return <g className={'sch-part ' + (s.on ? 'live' : '')}><path d={`M0 ${y}H60M84 ${y}H${SCH_W}`}/><path d={`M60 ${y - 9}V${y + 9}L84 ${y}Z`} fill={s.on ? lampFill[s.lamp || 'red'] || lampFill.red : 'transparent'} fillOpacity={s.on ? 0.6 : 0}/><path d={`M84 ${y - 9}V${y + 9}M70 ${y - 13}l8 -8M78 ${y - 13}l8 -8`}/></g>;
    case 'diode': return <g className="sch-part"><path d={`M0 ${y}H60M84 ${y}H${SCH_W}`}/><path d={`M60 ${y - 9}V${y + 9}L84 ${y}ZM84 ${y - 9}V${y + 9}`}/></g>;
    case 'cap': return <g className="sch-part"><path d={`M0 ${y}H66M82 ${y}H${SCH_W}M66 ${y - 10}V${y + 10}M82 ${y - 10}V${y + 10}`}/></g>;
    case 'resistor': return <g className={'sch-part ' + (s.on ? 'live' : '')}><path d={`M0 ${y}H50M98 ${y}H${SCH_W}`}/><rect x="50" y={y - 6} width="48" height="12"/></g>;
    case 'meter': return <g className="sch-part"><path d={`M0 ${y}H62M86 ${y}H${SCH_W}`}/><circle cx={MID} cy={y} r="12"/><text x={MID} y={y + 4} className="sch-text">{p.deco}</text></g>;
    case 'motor2': return <g className={'sch-part ' + (s.on ? 'live' : '')}><path d={`M0 ${y}H60M88 ${y}H${SCH_W}`}/><circle cx={MID} cy={y} r="14"/><text x={MID} y={y + 4} className="sch-text">M</text></g>;
    case 'motor1': {
      const y2 = p.y2!;
      return <g className={'sch-part ' + (s.on ? 'live' : '')}><path d={`M0 ${y}H60M88 ${y}H${SCH_W}M${MID} ${y + 14}V${y2}H${SCH_W}`}/><circle cx={MID} cy={y} r="14"/><text x={MID} y={y + 1} className="sch-text">M</text><text x={MID} y={y + 10} className="sch-text small">1~</text></g>;
    }
    case 'motor3': {
      const cx = 100, cy = y + SCH_PITCH, r = 34, edge = (yy: number) => cx - Math.sqrt(Math.max(0, r * r - (yy - cy) ** 2));
      return <g className={'sch-part ' + (s.on ? 'live' : '')}><circle cx={cx} cy={cy} r={r}/>
        {[0, 1, 2].map(i => <path key={i} d={`M0 ${y + i * SCH_PITCH}H${edge(y + i * SCH_PITCH)}`}/>)}
        <path d={`M0 ${y + 3 * SCH_PITCH}H${cx}V${cy + r}`}/><text x={cx} y={cy} className="sch-text big">M</text><text x={cx} y={cy + 14} className="sch-text">3~</text></g>;
    }
    case 'motor6': {
      const cx = MID, cy = y + SCH_PITCH, r = 30, dx = (yy: number) => Math.sqrt(Math.max(0, r * r - (yy - cy) ** 2));
      return <g className={'sch-part ' + (s.on ? 'live' : '')}><circle cx={cx} cy={cy} r={r}/>
        {[0, 1, 2].map(i => { const yy = y + i * SCH_PITCH; return <path key={i} d={`M0 ${yy}H${cx - dx(yy)}M${cx + dx(yy)} ${yy}H${SCH_W}`}/>; })}
        <path d={`M0 ${y + 3 * SCH_PITCH}H${cx}V${cy + r}`}/><text x={cx} y={cy + 1} className="sch-text big">M</text><text x={cx} y={cy + 14} className="sch-text">3~</text></g>;
    }
    case 'line': return <g className={'sch-part ' + (s.running && s.on ? 'live' : '')}><path d={`M0 ${y}H${SCH_W}`}/>{p.deco === 'term' && <><circle cx="52" cy={y} r="3.5" className="ring"/><circle cx="96" cy={y} r="3.5" className="ring"/></>}</g>;
    case 'bus': return <g className="sch-part"><path d={`M30 ${y}V${y + (p.n! - 1) * SCH_PITCH}`} className="heavy"/>{Array.from({length: p.n!}, (_, i) => <path key={i} d={`M0 ${y + i * SCH_PITCH}H30`}/>)}<text x="50" y={y + ((p.n! - 1) * SCH_PITCH) / 2 + 4} className="sch-text big">{p.text}</text></g>;
    case 'transformer': {
      const y1 = y + SCH_PITCH, wind = (x: number, dir: number) => `M${x} ${y}` + Array.from({length: 4}, () => `a3 3 0 0 ${dir} 0 6`).join('');
      return <g className="sch-part"><path d={`M0 ${y}H56M0 ${y1}H56M${SCH_W} ${y}H92M${SCH_W} ${y1}H92`}/><path d={wind(56, 1)}/><path d={wind(92, 0)}/><path d={`M70 ${y - 4}V${y1 + 4}M78 ${y - 4}V${y1 + 4}`} className="heavy"/></g>;
    }
    case 'diamond': return <g className={'sch-part ' + (s.on ? 'live' : '')}><path d={`M0 ${y}H64M64 ${y}L74 ${y - 9}L84 ${y}L74 ${y + 9}Z`}/></g>;
    case 'junction': return <g className="sch-part"><path d={`M10 ${p.y}V${p.y2}`}/><circle cx="10" cy={p.y} r="2.2" className="dot"/></g>;
    case 'block': {
      const h = (p.n! - 1) * SCH_PITCH + 24;
      return <g className={'sch-part ' + (s.on ? 'live' : '')}><rect x="28" y={y - 12} width="92" height={h}/>{(p.left || []).map((_, i) => <path key={'l' + i} d={`M0 ${y + i * SCH_PITCH}H28`}/>)}{(p.right || []).map((_, i) => <path key={'r' + i} d={`M120 ${y + i * SCH_PITCH}H${SCH_W}`}/>)}<text x={MID} y={y - 12 + h / 2 + 4} className="sch-text big">{p.text}</text></g>;
    }
    case 'stub': return <g className="sch-part"><path d={`M${SCH_W - 20} ${y}H${SCH_W}`}/></g>;
    default: return null;
  }
}

/** Boxless IEC-style schematic symbol for one device. */
export default function SchematicSymbol({d, s}: {d: Definition; s: SymState}) {
  const lay = schematicLayout(d);
  return <g className="sch-sym" pointerEvents="none">
    {lay.links.map((l, i) => <path key={i} d={`M${l.x} ${l.y1}V${l.y2}`} className="sch-link"/>)}
    {lay.parts.map((p, i) => <Part1 key={i} p={p} s={s}/>)}
  </g>;
}
