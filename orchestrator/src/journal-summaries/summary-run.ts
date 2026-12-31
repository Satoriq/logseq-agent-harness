import type { BackgroundModel } from '../providers/background-questions.ts';

/** One run: who writes, how far it is, and the way to end it. */
export class SummaryRun {
  readonly model: BackgroundModel;
  readonly graph: string;
  readonly controller: AbortController = new AbortController();
  #done = 0;
  #total = 0;

  constructor(model: BackgroundModel, graph: string) {
    this.model = model;
    this.graph = graph;
  }

  get progress(): { done: number; total: number; model: string } {
    return { done: this.#done, total: this.#total, model: this.model.label };
  }

  expect(steps: number): void {
    this.#total = steps;
  }

  finishStep(): void {
    this.#done += 1;
  }
}
