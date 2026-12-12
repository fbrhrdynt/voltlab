import {z} from 'zod';

/**
 * Generic IEC 61131-3 style ladder logic used by the standalone Ladder workspace and by
 * PLC / logic-module components on the wiring canvas. Educational model: one scan per
 * evaluation, rungs solved top to bottom with immediate bit updates.
 */
export type Operand = string; // I1..I16, Q1..Q16, M1..M32, T1..T16, C1..C16
export type ContactKind = 'NO' | 'NC' | 'P' | 'N';
export type OutputKind = 'COIL' | 'NCOIL' | 'SET' | 'RESET' | 'TON' | 'TOF' | 'TONTOF' | 'FLASH' | 'CTU';
export type LadderContact = {kind: ContactKind; ref: Operand};
export type LadderOutput = {kind: OutputKind; ref: Operand; preset?: number; presetOff?: number};
export type Rung = {id: string; comment?: string; branches: LadderContact[][]; output: LadderOutput};
export type Program = {rungs: Rung[]};
export type InputConfig = {label?: string; kind: 'push' | 'switch'};
export type LadderWorkspace = {program: Program; inputs: Record<string, InputConfig>; outputs: Record<string, {label?: string; color?: string}>};

const operand = z.string().regex(/^(I|Q|M|T|C)([1-9]|[1-2][0-9]|3[0-2])$/);
export const ProgramSchema = z.object({
  rungs: z.array(z.object({
    id: z.string().min(1).max(60),
    comment: z.string().max(120).optional(),
    branches: z.array(z.array(z.object({kind: z.enum(['NO', 'NC', 'P', 'N']), ref: operand})).max(8)).min(1).max(6),
    output: z.object({
      kind: z.enum(['COIL', 'NCOIL', 'SET', 'RESET', 'TON', 'TOF', 'TONTOF', 'FLASH', 'CTU']),
      ref: operand,
      preset: z.number().finite().min(0).max(3600).optional(),
      presetOff: z.number().finite().min(0).max(3600).optional(),
    }),
  })).max(64),
});
export const LadderWorkspaceSchema = z.object({
  program: ProgramSchema,
  inputs: z.record(z.string(), z.object({label: z.string().max(40).optional(), kind: z.enum(['push', 'switch'])})),
  outputs: z.record(z.string(), z.object({label: z.string().max(40).optional(), color: z.string().max(20).optional()})),
});

export type TimerMemory = {in: boolean; since: number; armed: boolean};
export type CounterMemory = {count: number; prev: boolean};
export type LadderMemory = {bits: Record<string, boolean>; timers: Record<string, TimerMemory>; counters: Record<string, CounterMemory>; edges: Record<string, boolean>};
export type RungTrace = {branches: {closed: boolean[]; powered: boolean[]; flow: boolean}[]; out: boolean};
export type ScanResult = {memory: LadderMemory; bits: Record<string, boolean>; traces: RungTrace[]; nextEventAt: number | null; counting: boolean};

export const emptyMemory = (): LadderMemory => ({bits: {}, timers: {}, counters: {}, edges: {}});

/** Generic timer behaviour shared by timer relays on the canvas and ladder timers. */
export function timerOutput(mode: string, mem: TimerMemory, now: number, delay: number, delayOff = delay): boolean {
  const elapsed = (now - mem.since) / 1000;
  if (mode === 'TOF') return mem.in || (mem.armed && elapsed < delay);
  if (mode === 'TONTOF') return mem.in ? elapsed >= delay : mem.armed && elapsed < delayOff;
  if (mode === 'FLASH') return mem.in && Math.floor(elapsed / Math.max(0.05, delay)) % 2 === 0;
  return mem.in && elapsed >= delay; // TON
}
/** Absolute time (ms) of the next output change of a timer, or null when idle. */
export function timerNextEvent(mode: string, mem: TimerMemory, now: number, delay: number, delayOff = delay): number | null {
  const elapsed = (now - mem.since) / 1000;
  if (mode === 'FLASH') {
    if (!mem.in) return null;
    const period = Math.max(0.05, delay);
    return mem.since + (Math.floor(elapsed / period) + 1) * period * 1000;
  }
  if (mem.in) {
    if (mode === 'TOF') return null;
    return elapsed < delay ? mem.since + delay * 1000 : null;
  }
  if (!mem.armed) return null;
  const off = mode === 'TONTOF' ? delayOff : delay;
  return mode !== 'TON' && elapsed < off ? mem.since + off * 1000 : null;
}
/** Update a timer's input; returns the new memory. `out` is the output just before the change. */
export function timerInput(mem: TimerMemory | undefined, input: boolean, now: number, out: boolean): TimerMemory {
  if (!mem) return {in: input, since: now, armed: false};
  if (mem.in === input) return mem;
  return {in: input, since: now, armed: input ? false : out};
}
/** Seconds elapsed/remaining for display. */
export function timerProgress(mode: string, mem: TimerMemory | undefined, now: number, delay: number, delayOff = delay) {
  if (!mem) return {elapsed: 0, total: delay, active: false};
  const elapsed = (now - mem.since) / 1000;
  if (mem.in && (mode === 'TON' || mode === 'TONTOF')) return {elapsed: Math.min(elapsed, delay), total: delay, active: elapsed < delay};
  if (mem.in && mode === 'FLASH') return {elapsed: elapsed % Math.max(0.05, delay), total: delay, active: true};
  if (!mem.in && mem.armed && (mode === 'TOF' || mode === 'TONTOF')) {
    const total = mode === 'TONTOF' ? delayOff : delay;
    return {elapsed: Math.min(elapsed, total), total, active: elapsed < total};
  }
  return {elapsed: 0, total: delay, active: false};
}

function read(ref: string, bits: Record<string, boolean>) { return !!bits[ref]; }

/**
 * One PLC scan. `inputs` provides I-bits. Q, M, T and C bits persist in memory.
 */
export function scan(program: Program, inputs: Record<string, boolean>, previous: LadderMemory, now: number, running = true): ScanResult {
  const memory: LadderMemory = {bits: {...previous.bits}, timers: {...previous.timers}, counters: {...previous.counters}, edges: {...previous.edges}};
  if (!running) return {memory: emptyMemory(), bits: {...inputs}, traces: program.rungs.map(r => ({branches: r.branches.map(b => ({closed: b.map(() => false), powered: b.map(() => false), flow: false})), out: false})), nextEventAt: null, counting: false};
  const bits = memory.bits;
  for (const k of Object.keys(bits)) if (k.startsWith('I')) delete bits[k];
  Object.assign(bits, inputs);
  // Refresh timer done bits for elapsed time before the scan.
  const timerDefs = new Map<string, LadderOutput>();
  for (const r of program.rungs) if (['TON', 'TOF', 'TONTOF', 'FLASH'].includes(r.output.kind)) timerDefs.set(r.output.ref, r.output);
  for (const [ref, def] of timerDefs) { const m = memory.timers[ref]; if (m) bits[ref] = timerOutput(def.kind, m, now, def.preset ?? 1, def.presetOff ?? def.preset ?? 1); }
  const traces: RungTrace[] = [];
  const nextEdges: Record<string, boolean> = {};
  program.rungs.forEach((rung, ri) => {
    const branchTraces = rung.branches.map((branch, bi) => {
      let flow = true; const closed: boolean[] = [], powered: boolean[] = [];
      branch.forEach((ct, ci) => {
        const v = read(ct.ref, bits), edgeKey = `${ri}.${bi}.${ci}`;
        const prev = previous.edges[edgeKey] ?? v;
        nextEdges[edgeKey] = v;
        const isClosed = ct.kind === 'NO' ? v : ct.kind === 'NC' ? !v : ct.kind === 'P' ? v && !prev : !v && prev;
        powered.push(flow);
        closed.push(isClosed);
        flow = flow && isClosed;
      });
      return {closed, powered, flow};
    });
    const out = branchTraces.some(b => b.flow);
    const o = rung.output;
    if (o.kind === 'COIL') bits[o.ref] = out;
    else if (o.kind === 'NCOIL') bits[o.ref] = !out;
    else if (o.kind === 'SET') { if (out) bits[o.ref] = true; }
    else if (o.kind === 'RESET') {
      if (out) { bits[o.ref] = false; if (o.ref.startsWith('C')) memory.counters[o.ref] = {count: 0, prev: memory.counters[o.ref]?.prev ?? false}; if (o.ref.startsWith('T')) delete memory.timers[o.ref]; }
    } else if (o.kind === 'CTU') {
      const c = memory.counters[o.ref] ?? {count: 0, prev: false};
      const count = out && !c.prev ? c.count + 1 : c.count;
      memory.counters[o.ref] = {count, prev: out};
      bits[o.ref] = count >= Math.max(1, Math.round(o.preset ?? 3));
    } else {
      const before = memory.timers[o.ref] ? timerOutput(o.kind, memory.timers[o.ref], now, o.preset ?? 1, o.presetOff ?? o.preset ?? 1) : false;
      memory.timers[o.ref] = timerInput(memory.timers[o.ref], out, now, before);
      bits[o.ref] = timerOutput(o.kind, memory.timers[o.ref], now, o.preset ?? 1, o.presetOff ?? o.preset ?? 1);
    }
    traces.push({branches: branchTraces, out});
  });
  memory.edges = nextEdges;
  let nextEventAt: number | null = null, counting = false;
  for (const [ref, def] of timerDefs) {
    const m = memory.timers[ref]; if (!m) continue;
    const t = timerNextEvent(def.kind, m, now, def.preset ?? 1, def.presetOff ?? def.preset ?? 1);
    if (t !== null) { counting = true; nextEventAt = nextEventAt === null ? t : Math.min(nextEventAt, t); }
  }
  // Edge contacts are only true for one scan: request a follow-up scan to clear them.
  if (program.rungs.some(r => r.branches.some(b => b.some(c => c.kind === 'P' || c.kind === 'N')))) {
    const pendingEdge = Object.entries(nextEdges).some(([k, v]) => (previous.edges[k] ?? v) !== v);
    if (pendingEdge) nextEventAt = nextEventAt === null ? now + 50 : Math.min(nextEventAt, now + 50);
  }
  return {memory, bits, traces, nextEventAt, counting};
}

export function parseProgram(text: unknown): Program {
  if (typeof text !== 'string' || !text.trim()) return {rungs: []};
  try { const r = ProgramSchema.safeParse(JSON.parse(text)); return r.success ? r.data : {rungs: []}; } catch { return {rungs: []}; }
}

let seq = 0;
export const rungId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;
export const newRung = (ref = 'Q1'): Rung => ({id: rungId(), branches: [[{kind: 'NO', ref: 'I1'}]], output: {kind: 'COIL', ref}});

/** Ready-made programs for learning. */
export const ladderExamples: {id: string; name: string; description: string; workspace: LadderWorkspace}[] = [
  {
    id: 'start-stop', name: 'START / STOP self-holding', description: 'I1 START (NO), I2 STOP (NC wired, read as NO), Q1 holds itself.',
    workspace: {
      program: {rungs: [
        {id: 'ex1a', comment: 'Motor contactor with self-holding', branches: [[{kind: 'NO', ref: 'I1'}, {kind: 'NC', ref: 'I2'}], [{kind: 'NO', ref: 'Q1'}, {kind: 'NC', ref: 'I2'}]], output: {kind: 'COIL', ref: 'Q1'}},
        {id: 'ex1b', comment: 'Running pilot light', branches: [[{kind: 'NO', ref: 'Q1'}]], output: {kind: 'COIL', ref: 'Q2'}},
        {id: 'ex1c', comment: 'Stopped pilot light', branches: [[{kind: 'NC', ref: 'Q1'}]], output: {kind: 'COIL', ref: 'Q3'}},
      ]},
      inputs: {I1: {label: 'START', kind: 'push'}, I2: {label: 'STOP', kind: 'push'}},
      outputs: {Q1: {label: 'K1 motor', color: 'green'}, Q2: {label: 'H1 RUN', color: 'green'}, Q3: {label: 'H2 STOP', color: 'red'}},
    },
  },
  {
    id: 'star-delta', name: 'Star-delta starter', description: 'Main + star contactor, TON switches to delta after 5 s with interlock.',
    workspace: {
      program: {rungs: [
        {id: 'ex2a', comment: 'KM1 main contactor', branches: [[{kind: 'NO', ref: 'I1'}, {kind: 'NC', ref: 'I2'}], [{kind: 'NO', ref: 'Q1'}, {kind: 'NC', ref: 'I2'}]], output: {kind: 'COIL', ref: 'Q1'}},
        {id: 'ex2b', comment: 'Star-to-delta changeover time', branches: [[{kind: 'NO', ref: 'Q1'}]], output: {kind: 'TON', ref: 'T1', preset: 5}},
        {id: 'ex2c', comment: 'KM3 star, interlocked with delta', branches: [[{kind: 'NO', ref: 'Q1'}, {kind: 'NC', ref: 'T1'}, {kind: 'NC', ref: 'Q3'}]], output: {kind: 'COIL', ref: 'Q2'}},
        {id: 'ex2d', comment: 'KM2 delta, interlocked with star', branches: [[{kind: 'NO', ref: 'Q1'}, {kind: 'NO', ref: 'T1'}, {kind: 'NC', ref: 'Q2'}]], output: {kind: 'COIL', ref: 'Q3'}},
      ]},
      inputs: {I1: {label: 'START', kind: 'push'}, I2: {label: 'STOP', kind: 'push'}},
      outputs: {Q1: {label: 'KM1 main'}, Q2: {label: 'KM3 star'}, Q3: {label: 'KM2 delta'}},
    },
  },
  {
    id: 'flasher', name: 'Alarm flasher + counter', description: 'I1 arms a flashing alarm; every 3 product pulses on I2 lights Q2; I3 resets.',
    workspace: {
      program: {rungs: [
        {id: 'ex3a', comment: 'Alarm armed (set/reset latch)', branches: [[{kind: 'NO', ref: 'I1'}]], output: {kind: 'SET', ref: 'M1'}},
        {id: 'ex3b', branches: [[{kind: 'NO', ref: 'I3'}]], output: {kind: 'RESET', ref: 'M1'}},
        {id: 'ex3c', comment: 'Blink at 0.5 s', branches: [[{kind: 'NO', ref: 'M1'}]], output: {kind: 'FLASH', ref: 'T1', preset: 0.5}},
        {id: 'ex3d', branches: [[{kind: 'NO', ref: 'T1'}]], output: {kind: 'COIL', ref: 'Q1'}},
        {id: 'ex3e', comment: 'Count products', branches: [[{kind: 'NO', ref: 'I2'}]], output: {kind: 'CTU', ref: 'C1', preset: 3}},
        {id: 'ex3g', comment: 'Reset count', branches: [[{kind: 'NO', ref: 'I3'}]], output: {kind: 'RESET', ref: 'C1'}},
        {id: 'ex3f', branches: [[{kind: 'NO', ref: 'C1'}]], output: {kind: 'COIL', ref: 'Q2'}},
      ]},
      inputs: {I1: {label: 'ARM', kind: 'push'}, I2: {label: 'PRODUCT', kind: 'push'}, I3: {label: 'RESET', kind: 'push'}},
      outputs: {Q1: {label: 'Beacon', color: 'yellow'}, Q2: {label: 'Batch full', color: 'blue'}},
    },
  },
];
export const defaultLadder = (): LadderWorkspace => JSON.parse(JSON.stringify(ladderExamples[0].workspace));
