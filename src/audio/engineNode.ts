import type { BikeSpec } from '../physics/specs';

type Sound = BikeSpec['sound'];
export interface EngineVoice { node: AudioNode; set(rpm: number, load: number, on: number): void; tune(s: Sound): void }
const loaded: WeakMap<BaseAudioContext, Promise<string | void>> = new WeakMap();

/**
 * One running engine. Browsers only allow AudioWorklet on https and localhost, so when friends join over plain
 * http the same code runs through the older ScriptProcessor instead.
 */
export async function engineVoice(ctx: AudioContext, sound: Sound): Promise<EngineVoice> {
  const url = `${import.meta.env.BASE_URL}engine-worklet.js`;
  if (!loaded.has(ctx)) loaded.set(ctx, ctx.audioWorklet ? ctx.audioWorklet.addModule(url) : fetch(url).then((r) => r.text()));
  const code = await loaded.get(ctx);
  if (typeof code !== 'string') {
    const node = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { sound } }), P = node.parameters;
    return { node, tune: (s) => node.port.postMessage(s), set: (rpm, load, on) => { P.get('rpm')!.value = rpm; P.get('load')!.value = load; P.get('on')!.value = on; } };
  }
  let Made: any;
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', code)(class { port: { onmessage?: (e: { data: Sound }) => void } = {}; }, (_: string, c: unknown) => { Made = c; }, ctx.sampleRate);
  const run = new Made({ processorOptions: { sound } }), p = { rpm: [0], load: [0], on: [0] }, node = ctx.createScriptProcessor(1024, 0, 1);
  node.onaudioprocess = (e) => { run.process(null, [[e.outputBuffer.getChannelData(0)]], p); };
  return { node, tune: (s) => run.port.onmessage({ data: s }), set: (rpm, load, on) => { p.rpm[0] = rpm; p.load[0] = load; p.on[0] = on; } };
}
