import type {
  IEngineWorker,
  MessageData,
  MessageEvent,
  WorkerOptions,
} from "./EngineWorker";

export class NativeWorker implements IEngineWorker {
  private ws!: WebSocket;
  private ready: boolean = false;
  private shouldTerminate: boolean = false;
  private callback: null | ((e: MessageEvent) => void) = null;
  private errorCallback: null | (() => void) = null;
  private options: WorkerOptions = { hash: 128, threads: 1 };

  constructor(
    hash: number = 128,
    threads: number = 1,
    chess960: boolean = false
  ) {
    this.connect(hash, threads, chess960);
  }

  private connect(hash: number, threads: number, chess960: boolean) {
    this.ws = new WebSocket("ws://localhost:7654");

    this.options.hash = hash;
    this.options.threads = threads;

    this.ws.onopen = () => {
      this.ready = true;
      this.postMessage("stop");
      this.postMessage("uci");
      this.postMessage("setoption name Hash value " + hash);
      this.postMessage("setoption name Threads value " + threads);
      this.postMessage("setoption name UCI_Chess960 value " + chess960);
      this.postMessage("isready");
      this.postMessage("ucinewgame");

      // Tell the EngineWorker that we are ready to search
      this.callback?.({ data: "bestmove 0000" });
    };
    this.ws.onmessage = this.callback;
    this.ws.onerror = () => {
      this.ready = false;
      this.ws.close();
      this.errorCallback?.();
    };
    this.ws.onclose = () => {
      if (this.shouldTerminate) return;
      this.ready = false;
      setTimeout(() => this.connect(hash, threads, chess960), 1000);
    };
  }

  getOptions(): WorkerOptions {
    return this.options;
  }

  public isReady() {
    return this.ready;
  }

  public onError(callback: () => void): void {
    this.errorCallback = () => callback();
  }

  public onMessage(callback: (e: MessageData) => void) {
    this.callback = (e) => callback(e.data);
    this.ws.onmessage = this.callback;
  }

  public postMessage(e: MessageData) {
    if (!this.ready || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(e);
  }

  public terminate() {
    this.shouldTerminate = true;
    this.ready = false;
    this.ws.close();
  }
}
