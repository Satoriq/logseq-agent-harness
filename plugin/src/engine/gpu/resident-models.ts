import type { NativeModelProgress } from './native-chat-types.ts';

/** Which models hold GPU memory at the same time. */

type Disposable = { dispose(): void | Promise<void> };
type OnProgress = (progress: NativeModelProgress) => void;
type Resident = { id: string; model: Disposable };

/**
 * `search` models are small and stay loaded side by side. The `speech` model
 * has a worker of its own. A `chat` model gets its worker's GPU alone: with
 * its growing cache it can fail next to others on otherwise capable machines.
 */
export type ResidentRole = 'search' | 'speech' | 'chat';

const LOADED_ALONE: ReadonlySet<ResidentRole> = new Set(['chat']);
/** One chat model and one voice model at a time; search models are kept apart by their id. */
const ONE_PER_ROLE: ReadonlySet<ResidentRole> = new Set(['chat', 'speech']);

type LoadRequest<Model extends Disposable> = {
  role: ResidentRole;
  id: string;
  create: (onProgress?: OnProgress) => Promise<Model>;
  onProgress?: OnProgress | undefined;
};

export class ResidentModels {
  readonly #roles = new Map<ResidentRole, readonly Resident[]>();
  readonly #onCrowded: (error: unknown) => void;

  /** `onCrowded` hears about a model that did not fit next to the others. */
  constructor(onCrowded: (error: unknown) => void = () => undefined) {
    this.#onCrowded = onCrowded;
  }

  get isEmpty(): boolean {
    return [...this.#roles.values()].every((residents) => residents.length === 0);
  }

  /** The loaded model, or a newly loaded one after making the room its role needs. */
  async activate<Model extends Disposable>(request: LoadRequest<Model>): Promise<Model> {
    const { role, id } = request;
    await this.#makeRoom(role, id);
    const loaded = this.#of(role).find((resident) => resident.id === id);
    // The id names one kind of model, so the stored one has the caller's type.
    if (loaded) return loaded.model as Model;

    const model = await this.#create(request);
    this.#roles.set(role, [...this.#of(role), { id, model }]);
    return model;
  }

  /** Frees one role's models, or only the one with this id. True when one was loaded. */
  async release(role: ResidentRole, id?: string): Promise<boolean> {
    const residents = this.#of(role);
    const released = residents.filter((resident) => id === undefined || resident.id === id);
    this.#roles.set(
      role,
      residents.filter((resident) => !released.includes(resident)),
    );
    for (const { model } of released) await model.dispose();

    return released.length > 0;
  }

  async #create<Model extends Disposable>({ create, onProgress }: LoadRequest<Model>): Promise<Model> {
    try {
      return await create(onProgress);
    } catch (error) {
      if (this.isEmpty) throw error;

      // Too little memory looks different on every GPU, so any failed load gets one try with the GPU to itself.
      this.#onCrowded(error);
      for (const role of this.#roles.keys()) await this.release(role);
      return create(onProgress);
    }
  }

  async #makeRoom(role: ResidentRole, id: string): Promise<void> {
    for (const other of this.#roles.keys()) {
      if (other !== role && (LOADED_ALONE.has(role) || LOADED_ALONE.has(other))) await this.release(other);
    }

    if (!ONE_PER_ROLE.has(role)) return;

    for (const resident of this.#of(role)) if (resident.id !== id) await this.release(role, resident.id);
  }

  #of(role: ResidentRole): readonly Resident[] {
    return this.#roles.get(role) ?? [];
  }
}
