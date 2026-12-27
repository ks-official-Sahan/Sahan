import type { MediaProvider } from "./media";

// Moving files between Media accounts (tables media_moves and media_move_items,
// spec #199). lib/media/move/core.ts decides; this only stores.

/** The most files one start takes from the Library. */
export const MAX_CHOSEN = 200;

/** Where one file is stored. */
export interface FileLocation {
  provider: MediaProvider;
  accountId: string;
  publicId: string;
  url: string;
}

/** Something whose stored or shown address changed, with what names its pages (Place.refresh). */
export interface ChangedEntity {
  entity: string;
  id: string;
  refresh: Record<string, string | null>;
}

export type MoveState = "running" | "paused" | "finished";
/** waiting -> copied -> switched -> done (the old copy is deleted), or failed, or undone. */
export type MoveItemState = "waiting" | "copied" | "switched" | "done" | "failed" | "undone";
export type MovedEntity = "MediaAsset" | "Feedback" | "TrashItem";

export interface MediaMoveRow {
  id: string;
  /** Null: files chosen in the library. */
  fromAccountId: string | null;
  toAccountId: string;
  state: MoveState;
  /** Why it stopped by itself. */
  note: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** One file, where it is now and what owns it. */
export interface MovableFile {
  entityType: MovedEntity;
  entityId: string;
  label: string;
  resourceType: "image" | "video";
  format: string;
  folder: string;
  /** 0 when it was never recorded (a Feedback avatar). */
  sizeBytes: number;
  fromProvider: MediaProvider;
  fromAccountId: string;
  fromPublicId: string;
  fromUrl: string;
}

export interface MediaMoveItemRow extends MovableFile {
  id: string;
  moveId: string;
  toPublicId: string | null;
  toUrl: string | null;
  sha256: string | null;
  state: MoveItemState;
  error: string | null;
  attempts: number;
  openKey: string | null;
  claimToken: string | null;
  claimedUntil: Date | null;
  switchedAt: Date | null;
  cleanAfter: Date | null;
}

export type MoveItemPatch = Partial<
  Pick<MediaMoveItemRow, "toPublicId" | "toUrl" | "sha256" | "sizeBytes" | "state" | "error" | "attempts" | "openKey" | "claimToken" | "claimedUntil" | "switchedAt" | "cleanAfter">
>;

export interface MoveCount {
  moveId: string;
  state: MoveItemState;
  files: number;
  bytes: number;
}

export interface Claim {
  token: string;
  now: Date;
  until: Date;
}

/** An item with the account it goes to and who started the move. */
export type ClaimedItem = MediaMoveItemRow & { toAccountId: string; startedBy: string | null };

export interface MediaMoveRepo {
  /** Every upload, Feedback avatar and trashed file on an account. Site files are left out. */
  filesOn(accountId: string): Promise<MovableFile[]>;
  siteFilesOn(accountId: string): Promise<number>;
  /** The uploads with these media ids, and how many of the ids are site files. */
  chosen(mediaIds: readonly string[]): Promise<{ files: MovableFile[]; siteFiles: number }>;
  create(move: Pick<MediaMoveRow, "id" | "fromAccountId" | "toAccountId" | "createdById">): Promise<void>;
  /** Adds the files that no open item has. Returns how many were added. */
  addItems(moveId: string, files: readonly MovableFile[]): Promise<number>;
  get(id: string): Promise<MediaMoveRow | null>;
  /** Newest first. */
  list(take: number): Promise<MediaMoveRow[]>;
  counts(moveIds: readonly string[]): Promise<MoveCount[]>;
  /** By name. */
  items(moveId: string, states: readonly MoveItemState[], take: number, skip?: number): Promise<MediaMoveItemRow[]>;
  item(id: string): Promise<ClaimedItem | null>;
  /** Changes the state from one of `from`. True when it did. */
  setState(id: string, from: readonly MoveState[], to: MoveState, note?: string | null): Promise<boolean>;
  /** Ends a running move with no file left to move. Only inside a transaction: a retry waits for it. */
  finish(id: string): Promise<boolean>;
  /** Takes the next waiting or copied file of a running move that no run holds. */
  claimNext(moveId: string, claim: Claim): Promise<ClaimedItem | null>;
  /** Takes one switched item for an undo. */
  claimSwitched(id: string, claim: Claim): Promise<ClaimedItem | null>;
  /** The move that took the file away from this place, or the undo that did. */
  movedFrom(file: Pick<FileLocation, "accountId" | "publicId">): Promise<ClaimedItem | null>;
  /** True while a run holds a file of this move. */
  inFlight(moveId: string): Promise<boolean>;
  /** Takes the next item with a copy whose time is up. */
  claimCleanUp(claim: Claim): Promise<ClaimedItem | null>;
  /** Locks an item until the transaction ends. Null when the claim is no longer held. */
  lockClaimed(id: string, token: string): Promise<ClaimedItem | null>;
  /** Writes while the claim is held. False when it is not. */
  update(id: string, token: string, patch: MoveItemPatch): Promise<boolean>;
  /** Failed files wait again, unless another move has taken them. Returns how many. */
  retryFailed(moveId: string): Promise<number>;
  /** Files that no longer wait because the move was cancelled. Files being copied finish first. */
  dropWaiting(moveId: string, now: Date): Promise<number>;
  /** Moves nothing has worked on since `before`: running, or cancelled while a file was being copied. */
  stalled(before: Date): Promise<string[]>;
  /** The old and new address of every file moved since `since` whose old id is in the text. */
  corrections(text: string, since: Date): Promise<Array<{ from: string; to: string }>>;
  /** Changes the address everywhere it is saved (prisma/media-addresses.ts). Only inside a transaction. */
  replaceAddress(from: FileLocation, to: FileLocation): Promise<ChangedEntity[]>;
  isAddressUsed(file: FileLocation): Promise<boolean>;
}
