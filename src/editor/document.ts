/** An open file: its presets, their history, and how to save them. */
import { backupFilename, type Backup } from "../backup";
import { fromHex, toHex } from "../protocol/bytes";
import { bankNames, slotPosition } from "../protocol/models";
import { summarizePreset } from "../protocol/preset";
import { BODIES, PICKUPS, type PartName } from "./catalog";
import { GuitarPreset } from "./guitar-preset";
import { toGuitarPreset } from "./convert";
import type { EditablePreset, Part } from "./preset";
import type { SoundLibrary } from "./sound-library";
import { WorkbenchFile, WorkbenchPreset } from "./workbench-preset";

export interface SavedFile {
  filename: string;
  data: string | Uint8Array<ArrayBuffer>;
}

/** What differs between a guitar backup and a Workbench HD file. */
interface Format {
  readonly title: string;
  readonly modelType: number | null;
  bodies(presets: readonly EditablePreset[], library: SoundLibrary | null): Part[];
  pickups(presets: readonly EditablePreset[], library: SoundLibrary | null): Part[];
  save(presets: readonly EditablePreset[]): SavedFile;
}

function distinct(parts: readonly (Part | null)[]): Part[] {
  const byId = new Map(parts.filter((p) => p !== null).map((p) => [p.id, p]));
  return [...byId.values()].sort((a, b) => Number(!!a.missing) - Number(!!b.missing) || a.name.localeCompare(b.name));
}

/** Every part by name. In a list for distinct, parts with sound data come after these and replace them. */
function named(catalog: readonly PartName[]): Part[] {
  return catalog.map(({ code, name }) => ({ id: code, name, missing: true }));
}

export class EditorDocument {
  readonly title: string;
  readonly modelType: number | null;
  /** Set for backups, which hold presets the guitar can store. */
  readonly backup: Backup | null;
  /** Every body and pickup, once the user has opened their own Workbench HD sound file. */
  library: SoundLibrary | null = null;
  private readonly format: Format;
  private readonly original: readonly EditablePreset[];
  private history: (readonly EditablePreset[])[];
  private position = 0;
  private savedPosition = 0;

  private constructor(format: Format, presets: readonly EditablePreset[], backup: Backup | null) {
    this.format = format;
    this.title = format.title;
    this.modelType = format.modelType;
    this.original = presets;
    this.history = [presets];
    this.backup = backup;
  }

  static fromBackup(backup: Backup): EditorDocument {
    const presets = backup.presets.map((p) => GuitarPreset.fromBytes(fromHex(p.data)));
    const usable = (all: readonly EditablePreset[]) => all.filter((p) => !p.locked);
    return new EditorDocument(
      {
        title: `${backup.simulated ? "Simulated backup" : "Backup"} from ${new Date(backup.createdAt).toLocaleString()}`,
        modelType: backup.guitar.modelType,
        // The guitar's format contains its sounds, so parts can only come from
        // presets in this backup or from a library. Offer the originals too, or
        // replacing the last preset that uses a part would lose it. Where both
        // have a part, the later one wins: the guitar's own.
        bodies: (all, library) =>
          distinct([...named(BODIES), ...(library?.bodies ?? []), ...[...usable(presets), ...usable(all)].map((p) => p.body)]),
        pickups: (all, library) =>
          distinct([...named(PICKUPS), ...(library?.pickups ?? []), ...[...usable(presets), ...usable(all)].flatMap((p) => p.pickups)]),
        save(all) {
          const edited: Backup = {
            ...backup,
            edited: true,
            presets: all.map((preset, slot) => {
              const data = (preset as GuitarPreset).toBytes();
              return { slot, ...summarizePreset(data), data: toHex(data) };
            }),
          };
          return { filename: backupFilename(edited), data: JSON.stringify(edited, null, 1) };
        },
      },
      presets,
      backup,
    );
  }

  static fromWorkbenchFile(filename: string, data: Uint8Array): EditorDocument {
    const file = new WorkbenchFile(data);
    const parts = (catalog: typeof BODIES) => () =>
      distinct(catalog.map(({ workbenchId, name }) => ({ id: workbenchId, name })));
    return new EditorDocument(
      {
        title: filename,
        modelType: null,
        bodies: parts(BODIES),
        pickups: parts(PICKUPS),
        save: (all) => ({
          filename: `${filename.replace(/\.[^.]*$/, "")}-edited.${file.extension}`,
          data: file.write(all as readonly WorkbenchPreset[]) as Uint8Array<ArrayBuffer>,
        }),
      },
      file.presets,
      null,
    );
  }

  get presets(): readonly EditablePreset[] {
    return this.history[this.position]!;
  }
  get bodies(): Part[] {
    return this.format.bodies(this.presets, this.library);
  }
  get pickups(): Part[] {
    return this.format.pickups(this.presets, this.library);
  }
  get unsaved(): boolean {
    return this.position !== this.savedPosition;
  }
  get canUndo(): boolean {
    return this.position > 0;
  }
  get canRedo(): boolean {
    return this.position < this.history.length - 1;
  }

  isEdited(index: number): boolean {
    return this.presets[index] !== this.original[index];
  }

  replace(index: number, preset: EditablePreset): void {
    this.replaceAll(new Map([[index, preset]]));
  }

  /** Replaces several presets as one step to undo. */
  replaceAll(changes: ReadonlyMap<number, EditablePreset>): void {
    const presets = this.presets.map((preset, i) => changes.get(i) ?? preset);
    if (presets.every((preset, i) => preset === this.presets[i])) return;
    if (this.savedPosition > this.position) this.savedPosition = -1; // that state is about to be dropped
    this.history = [...this.history.slice(0, this.position + 1), presets];
    this.position++;
  }

  /** A preset copied from another file, in the form this one needs. */
  adopt(preset: EditablePreset, from: EditorDocument): EditablePreset {
    if (from === this) return preset;
    if (!this.backup) {
      if (preset instanceof WorkbenchPreset) return preset;
      throw new Error("A guitar preset can't be turned into a Workbench HD preset.");
    }
    if (from.backup?.simulated && !this.backup.simulated) {
      throw new Error("Presets from the simulated guitar can't go into a real backup.");
    }
    if (!(preset instanceof WorkbenchPreset)) return preset;
    if (!this.library) {
      throw new Error("To use a Workbench HD preset here, first open WB2Base.ast from your own copy of Workbench HD.");
    }
    return toGuitarPreset(preset, this.library);
  }

  revert(index: number): void {
    this.replace(index, this.original[index]!);
  }
  undo(): void {
    if (this.canUndo) this.position--;
  }
  redo(): void {
    if (this.canRedo) this.position++;
  }

  save(): SavedFile {
    return this.format.save(this.presets);
  }
  markSaved(): void {
    this.savedPosition = this.position;
  }

  /** The presets that share a model knob position with this one, in order, itself included. */
  bankOf(index: number): number[] {
    if (this.presets.length % 5 !== 0) return [index];
    const first = index - (index % 5);
    return [0, 1, 2, 3, 4].map((i) => first + i);
  }

  /** Where a preset sits, e.g. "Spank, pickup 5". */
  location(index: number): { bank: string; pickup: number | null } {
    if (this.presets.length < 60) return { bank: "", pickup: this.presets.length === 5 ? slotPosition(index).pickup : null };
    const { bank, pickup } = slotPosition(index);
    return { bank: bankNames(this.modelType)[bank]!, pickup };
  }
}
