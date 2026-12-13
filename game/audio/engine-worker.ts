import { synthesizeEngine, type EngineKind } from './engines';

// The first pull should never wait for a loop to be rendered. The audio context stays on the page.
const worker = self as unknown as {
  onmessage: (event: MessageEvent<{ kind: EngineKind; rate: number }>) => void;
  postMessage(data: { kind: EngineKind; samples: Float32Array }, transfer: Transferable[]): void;
};
worker.onmessage = ({ data: { kind, rate } }) => {
  const samples = synthesizeEngine(kind, rate);
  worker.postMessage({ kind, samples }, [samples.buffer]);
};
