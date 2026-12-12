import {getDef} from './catalog';
import {conductivePairs} from './engine';
import {Circuit,key} from './model';

/** Conductor insulation colours. `gnye` is the green-yellow protective earth conductor. */
export const wireColors = [
  {id: 'brown', hex: '#8b5a2b', name: 'Brown · L1 / L'},
  {id: 'black', hex: '#1f2328', name: 'Black · L2 / power'},
  {id: 'grey', hex: '#8a9299', name: 'Grey · L3'},
  {id: 'lightblue', hex: '#4aa3df', name: 'Light blue · N'},
  {id: 'gnye', hex: 'gnye', name: 'Green-yellow · PE'},
  {id: 'red', hex: '#d84a3f', name: 'Red · AC control / DC +'},
  {id: 'darkblue', hex: '#1d3f8f', name: 'Dark blue · DC control / 0 V'},
  {id: 'orange', hex: '#e8892b', name: 'Orange · external interlock'},
  {id: 'white', hex: '#e9ecef', name: 'White'},
  {id: 'violet', hex: '#8a5cc7', name: 'Violet'},
  {id: 'yellow', hex: '#e3c21a', name: 'Yellow'},
  {id: 'green', hex: '#2f9e5a', name: 'Green'},
] as const;
export const GNYE = 'gnye';
export type ColorScheme = 'iec60445' | 'iec60204';
export const colorSchemes: {id: ColorScheme; name: string; description: string}[] = [
  {id: 'iec60445', name: 'IEC 60445 · instalasi', description: 'L1 coklat, L2 hitam, L3 abu-abu, N biru muda, PE hijau-kuning; DC + merah, DC − biru tua.'},
  {id: 'iec60204', name: 'IEC 60204-1 · mesin/panel', description: 'Daya AC/DC hitam, kontrol AC merah, kontrol DC biru tua, N biru muda, PE hijau-kuning.'},
];
export type Role = 'L1' | 'L2' | 'L3' | 'L' | 'N' | 'PE' | 'DC+' | 'DC-' | 'CTRL_AC' | 'CTRL_DC' | 'UNKNOWN';

export function roleColor(role: Role, scheme: ColorScheme): string | null {
  const hex = (id: string) => wireColors.find(c => c.id === id)!.hex;
  if (role === 'PE') return GNYE;
  if (role === 'N') return hex('lightblue');
  if (scheme === 'iec60204') {
    if (role === 'L1' || role === 'L2' || role === 'L3' || role === 'L') return hex('black');
    if (role === 'CTRL_AC') return hex('red');
    if (role === 'DC+' || role === 'DC-' || role === 'CTRL_DC') return hex('darkblue');
    return null;
  }
  if (role === 'L1' || role === 'L') return hex('brown');
  if (role === 'L2') return hex('black');
  if (role === 'L3') return hex('grey');
  if (role === 'DC+' || role === 'CTRL_DC') return hex('red');
  if (role === 'DC-') return hex('darkblue');
  if (role === 'CTRL_AC') return hex('brown');
  return null;
}

/**
 * Classify every wire by the source conductor it can reach when all switching contacts are
 * closed (static topology). Coils, lamps and other loads separate nets: a net that only reaches
 * a source through a contact on the control side is classified as control.
 */
export function wireRoles(circuit: Circuit): Record<string, Role> {
  const parent = new Map<string, string>();
  const find = (s: string): string => { const p = parent.get(s) ?? s; if (p === s) return s; const r = find(p); parent.set(s, r); return r; };
  const join = (a: string, b: string) => { parent.set(find(a), find(b)); };
  for (const w of circuit.wires) join(key(w.from), key(w.to));
  for (const c of circuit.components) {
    const d = getDef(c.definitionId);
    const closedAll: string[][] = d.model === 'coil' ? [['13', '14'], ['21', '22'], ...(d.id === 'contactor' ? [['L1', 'T1'], ['L2', 'T2'], ['L3', 'T3']] : [])]
      : d.model === 'timer' ? [['15', '16'], ['15', '18']]
      : d.model === 'sensor' ? [['BN', 'BK'], ...(d.terminals.includes('WH') ? [['BN', 'WH']] : [])]
      : d.model === 'mechswitch' ? (d.terminals.length === 3 ? [['1', '2'], ['1', '3']] : d.id === 'door-interlock' ? [['11', '12'], ['21', '22']] : [['13', '14'], ['21', '22']])
      : d.model === 'selector3' ? [['11', '12'], ['13', '14'], ['21', '22']]
      : d.model === 'contact' ? [d.terminals]
      : d.model === 'plc' ? d.terminals.filter(t => t.startsWith('Q')).map(t => ['L+', t])
      : d.model === 'estop' ? Array.from({length: Math.floor(d.terminals.length / 2)}, (_, i) => [d.terminals[i * 2], d.terminals[i * 2 + 1]])
      : d.model === 'overload' ? [['L1', 'T1'], ['L2', 'T2'], ['L3', 'T3'], ['95', '96'], ['97', '98']]
      : conductivePairs({...c, state: {...c.state, closed: true, pressed: true, tripped: false}}, true);
    // Push buttons: NC contacts are closed at rest; treat both as closed for topology.
    const list = d.model === 'nc' || d.model === 'no' || d.model === 'switch' ? [d.terminals] : closedAll;
    for (const [a, b] of list) if (a && b) join(c.id + ':' + a, c.id + ':' + b);
  }
  const netRole = new Map<string, Role>();
  const mark = (node: string, role: Role) => { const r = find(node); if (!netRole.has(r)) netRole.set(r, role); };
  // Mark sources first (PE before others so a PE bar never inherits a phase role).
  for (const c of circuit.components) {
    const d = getDef(c.definitionId), at = (t: string) => c.id + ':' + t;
    if (d.model === 'three') { mark(at('PE'), 'PE'); mark(at('N'), 'N'); mark(at('L1'), 'L1'); mark(at('L2'), 'L2'); mark(at('L3'), 'L3'); }
    if (d.model === 'ac') { mark(at('PE'), 'PE'); mark(at('N'), 'N'); mark(at('L'), 'L'); }
    if (d.model === 'dc') { mark(at('−'), 'DC-'); mark(at('+'), 'DC+'); }
  }
  for (const c of circuit.components) if (c.definitionId === 'earth') for (const t of getDef(c.definitionId).terminals) mark(c.id + ':' + t, 'PE');
  for (const c of circuit.components) if (c.definitionId === 'neutral') for (const t of getDef(c.definitionId).terminals) mark(c.id + ':' + t, 'N');
  // A net that touches a control device (contact, coil, lamp, PLC I/O...) is a control conductor.
  const controlNet = new Set<string>();
  for (const c of circuit.components) {
    const d = getDef(c.definitionId);
    for (const t of d.terminals) {
      const control = ['no', 'nc', 'estop', 'switch', 'contact', 'timer', 'lamp', 'led', 'sensor', 'plc', 'mechswitch', 'selector3'].includes(d.model)
        || (d.model === 'coil' && !/^[LT][1-3]$/.test(t)) || (d.model === 'overload' && /^9[5-8]$/.test(t));
      if (control) controlNet.add(find(c.id + ':' + t));
    }
  }
  const roles: Record<string, Role> = {};
  for (const w of circuit.wires) {
    const root = find(key(w.from)), r = netRole.get(root), control = controlNet.has(root);
    if (r) roles[w.id] = control && ['L', 'L1', 'L2', 'L3'].includes(r) ? 'CTRL_AC' : control && r === 'DC+' ? 'CTRL_DC' : r;
    else {
      // Not reachable from a source with all contacts closed: guess from the devices at its ends.
      const ends = [w.from, w.to].map(e => circuit.components.find(c => c.id === e.componentId)).filter((c): c is NonNullable<typeof c> => !!c);
      roles[w.id] = ends.some(c => getDef(c.definitionId).model === 'motor') ? 'L1' : ends.some(c => !!c.properties.dc) ? 'CTRL_DC' : 'UNKNOWN';
    }
  }
  return roles;
}

export function applyStandardColors(circuit: Circuit, scheme: ColorScheme) {
  const roles = wireRoles(circuit);
  let changed = 0;
  for (const w of circuit.wires) {
    const color = roleColor(roles[w.id], scheme);
    if (color && w.properties.color !== color) { w.properties.color = color; changed++; }
  }
  return changed;
}

/** Colour to use when a new wire is drawn from `from` to `to`. */
export function colorForNewWire(circuit: Circuit, w: {id: string; from: {componentId: string; terminalId: string}; to: {componentId: string; terminalId: string}}, scheme: ColorScheme) {
  const probe: Circuit = {...circuit, wires: [...circuit.wires, {id: w.id, from: w.from, to: w.to, properties: {}}]};
  return roleColor(wireRoles(probe)[w.id], scheme) ?? '#d84a3f';
}

/** Live colouring by potential: phase angle → L1/L2/L3 colour, DC by level, dead = grey. */
export function potentialColor(p: [number, number] | undefined, kind: string | undefined): string {
  if (!p) return '#9aa4ab';
  const mag = Math.hypot(p[0], p[1]);
  if (kind === 'PE') return GNYE;
  if (mag < 0.5) return kind === 'DC' ? '#1d3f8f' : '#4aa3df';
  if (kind === 'DC') return '#e0402f';
  const angle = (Math.atan2(p[1], p[0]) * 180 / Math.PI + 360) % 360;
  if (angle < 60 || angle >= 300) return '#b5651d';
  if (angle >= 180) return '#2b2f36';
  return '#6c7a86';
}
export const isGnye = (c?: string) => c === GNYE;
export const solidColor = (c?: string) => (!c ? '#428cd3' : c === GNYE ? '#3f9b3a' : c);
