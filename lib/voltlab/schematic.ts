import type {Definition} from './catalog';

/**
 * Schematic (IEC-style) symbol layout. Every device is drawn as plain line symbols laid out in
 * horizontal rows: left terminal, symbol, right terminal. Wires attach to the end of the line.
 */
export const SCH_W = 148, SCH_TOP = 38, SCH_PITCH = 24;
const rowY = (i: number) => SCH_TOP + i * SCH_PITCH;

/** What makes a contact part change state. */
export type Drive = 'closed' | 'pressed' | 'tripped' | 'okclosed' | 'on' | 'always' | 'contact' | 'sensornc' | 'actuated' | 'pos0' | 'pos1' | 'pos2';
export type Part = {kind: string; y: number; y2?: number; n?: number; l?: string; r?: string; r2?: string; form?: 'no' | 'nc'; drive?: Drive; deco?: string; text?: string; left?: string[]; right?: string[]};
export type SchTerminal = {x: number; y: number; lx: number; ly: number; anchor: 'start' | 'end' | 'middle'};
export type SchLayout = {parts: Part[]; terminals: Record<string, SchTerminal>; links: {x: number; y1: number; y2: number}[]; bottom: number};

const cache = new Map<string, SchLayout>();
export function schematicLayout(d: Definition): SchLayout {
  let hit = cache.get(d.id);
  if (!hit) { hit = build(d); cache.set(d.id, hit); }
  return hit;
}

function build(d: Definition): SchLayout {
  const id = d.id, m = d.model, t = d.terminals;
  const parts: Part[] = [], terminals: Record<string, SchTerminal> = {}, links: SchLayout['links'] = [];
  let row = 0;
  const L = (k: string | undefined, y: number, inside = false) => { if (k) terminals[k] = {x: 0, y, lx: inside ? 30 : 4, ly: inside ? 3 : -6, anchor: 'start'}; };
  const R = (k: string | undefined, y: number, inside = false) => { if (k) terminals[k] = {x: SCH_W, y, lx: inside ? -30 : -4, ly: inside ? 3 : -6, anchor: 'end'}; };
  const contact = (l: string | undefined, r: string, form: 'no' | 'nc', drive: Drive, deco = '') => { const y = rowY(row++); parts.push({kind: 'contact', y, l, r, form, drive, deco}); L(l, y); R(r, y); return y; };
  const two = (kind: string, deco = '') => { const y = rowY(row++); parts.push({kind, y, l: t[0], r: t[1], deco}); L(t[0], y); R(t[1], y); return y; };
  const block = (lt: string[], rt: string[], text: string) => {
    const n = Math.max(lt.length, rt.length, 1);
    parts.push({kind: 'block', y: rowY(row), n, left: lt, right: rt, text});
    lt.forEach((k, i) => L(k, rowY(row + i), true)); rt.forEach((k, i) => R(k, rowY(row + i), true));
    row += n;
  };
  const link = (y1: number, y2: number) => { if (y2 > y1) links.push({x: 74, y1, y2}); };
  const coil = (l: string, r: string, deco = '') => { const y = rowY(row++); parts.push({kind: 'coil', y, l, r, deco}); L(l, y); R(r, y); return y; };
  const changeover = (l: string, r: string, r2: string, drive: Drive, deco = '') => { const y = rowY(row++), y2 = rowY(row++); parts.push({kind: 'changeover', y, y2, l, r, r2, drive, deco}); L(l, y); R(r, y); R(r2, y2); return y2; };

  if (id === 'dinrail') { /* mounting only: nothing to draw */ }
  else if (m === 'dc') two('dc');
  else if (m === 'ac' || m === 'three') {
    const n = t.length;
    parts.push({kind: 'source', y: rowY(0), n, text: m === 'three' ? '3~' : '~'});
    t.forEach((k, i) => R(k, rowY(i)));
    row = n;
  }
  else if (m === 'switch') contact(t[0], t[1], 'no', 'closed', 'switch');
  else if (m === 'no') contact(t[0], t[1], 'no', 'pressed', 'pb');
  else if (m === 'nc') contact(t[0], t[1], 'nc', 'pressed', 'pb');
  else if (m === 'estop') for (let i = 0; i + 1 < t.length; i += 2) contact(t[i], t[i + 1], 'nc', 'tripped', 'estop');
  else if (m === 'breaker') {
    if (id === 'fuse') two('fuse');
    else {
      const poles = d.poles || 1;
      const pairs = poles === 3 ? [['L1', 'T1'], ['L2', 'T2'], ['L3', 'T3']] : poles === 2 ? [['L', 'T'], ['N', 'R']] : [[t[0], t[1]]];
      const ys = pairs.map(p => contact(p[0], p[1], 'no', 'okclosed', 'breaker'));
      link(ys[0], ys[ys.length - 1]);
    }
  }
  else if (m === 'overload') {
    const ys = [1, 2, 3].map(i => { const y = rowY(row++); parts.push({kind: 'olpole', y, l: `L${i}`, r: `T${i}`}); L(`L${i}`, y); R(`T${i}`, y); return y; });
    contact('95', '96', 'nc', 'tripped', 'ol');
    const last = contact('97', '98', 'no', 'tripped', 'ol');
    link(ys[0], last);
  }
  else if (m === 'coil') {
    const mains = id === 'contactor' ? [1, 2, 3].map(i => contact(`L${i}`, `T${i}`, 'no', 'on', 'main')) : [];
    const cy = coil('A1', 'A2');
    contact('13', '14', 'no', 'on');
    const last = contact('21', '22', 'nc', 'on');
    link(mains[0] ?? cy, last);
  }
  else if (m === 'timer') {
    const cy = coil('A1', 'A2', 'timer');
    link(cy, changeover('15', '16', '18', 'on'));
  }
  else if (m === 'contact') contact(t[0], t[1], id === 'contact-nc' ? 'nc' : 'no', 'contact');
  else if (m === 'sensor') {
    const y0 = contact('BN', 'BK', 'no', 'on', 'sensor');
    if (t.includes('WH')) { const y1 = contact(undefined, 'WH', 'nc', 'sensornc', 'sensor'); parts.push({kind: 'junction', y: y0, y2: y1}); }
    const yd = rowY(row++); parts.push({kind: 'diamond', y: yd, l: 'BU'}); L('BU', yd);
    link(y0, yd);
  }
  else if (m === 'mechswitch') {
    if (t.length === 3) link(rowY(row), changeover('1', '2', '3', 'actuated', id));
    else if (id === 'door-interlock') { const cy = coil('A1', 'A2', 'lock'); contact('11', '12', 'nc', 'actuated', 'door'); link(cy, contact('21', '22', 'nc', 'actuated', 'door')); }
    else { const y = contact('13', '14', 'no', 'actuated', 'limit'); link(y, contact('21', '22', 'nc', 'actuated', 'limit')); }
  }
  else if (m === 'selector3') {
    const ys = [['11', '12', 'pos0'], ['13', '14', 'pos1'], ['21', '22', 'pos2']].map(([a, b, p]) => contact(a, b, 'no', p as Drive, 'sel'));
    link(ys[0], ys[2]);
  }
  else if (m === 'plc') block(t.filter(k => !k.startsWith('Q')), t.filter(k => k.startsWith('Q')), id === 'plc' ? 'PLC' : 'LM');
  else if (m === 'motor') {
    if (id === 'motor6') {
      parts.push({kind: 'motor6', y: rowY(0), n: 4});
      ['U1', 'V1', 'W1'].forEach((k, i) => L(k, rowY(i))); ['U2', 'V2', 'W2'].forEach((k, i) => R(k, rowY(i))); L('PE', rowY(3));
    } else {
      parts.push({kind: 'motor3', y: rowY(0), n: 4});
      ['U', 'V', 'W', 'PE'].forEach((k, i) => L(k, rowY(i)));
    }
    row = 4;
  }
  else if (id === 'motor1') {
    const y0 = rowY(0), y1 = rowY(1);
    parts.push({kind: 'motor1', y: y0, y2: y1, l: 'L', r: 'N'}); L('L', y0); R('N', y0); R('PE', y1); row = 2;
  }
  else if (id === 'dcmotor') two('motor2', 'M');
  else if (['lamp12', 'lamp', 'lampac'].includes(id)) two('lamp');
  else if (id === 'buzzer') two('lamp', 'BZ');
  else if (id === 'solenoid' || id === 'brake') two('coil', 'Y');
  else if (m === 'led') two('led');
  else if (m === 'resistor') two('resistor');
  else if (id === 'capacitor') two('cap');
  else if (id === 'diode') two('diode');
  else if (id === 'terminal') two('line', 'term');
  else if (id === 'cable') two('line');
  else if (id === 'neutral' || id === 'earth') {
    parts.push({kind: 'bus', y: rowY(0), n: t.length, text: id === 'earth' ? 'PE' : 'N'});
    t.forEach((k, i) => L(k, rowY(i))); row = t.length;
  }
  else if (id === 'control-transformer') {
    parts.push({kind: 'transformer', y: rowY(0), n: 2});
    L('1', rowY(0)); L('2', rowY(1)); R('3', rowY(0)); R('4', rowY(1)); row = 2;
  }
  else if (['meter', 'voltmeter', 'ammeter', 'continuity'].includes(id)) two('meter', id === 'ammeter' ? 'A' : id === 'continuity' ? 'Ω' : 'V');
  else if (id === 'vfd') block(['L1', 'L2', 'L3', 'PE', '24V', 'COM', 'DI1', 'AI1'], ['U', 'V', 'W'], 'VFD');
  else if (id === 'softstarter') block(['L1', 'L2', 'L3', 'A1', 'A2'], ['T1', 'T2', 'T3', '13', '14'], 'SS');
  else { const h = Math.ceil(t.length / 2); block(t.slice(0, h), t.slice(h), d.prefix); }

  // Safety net: any terminal the symbol did not place still gets a visible stub on the right.
  for (const k of t) if (!terminals[k]) { const y = rowY(row++); parts.push({kind: 'stub', y, r: k}); R(k, y); }
  return {parts, terminals, links, bottom: rowY(Math.max(row, 1) - 1) + 14};
}
