import {
  formatHLC,
  tickHLC,
} from './hlc';
import {
  applyChangeset,
  computeChangeset,
  createEmptyState,
} from './merge';
import type {
  SyncCardRecord,
  SyncChangeset,
  SyncCursor,
  SyncDeckRecord,
  SyncFolderRecord,
  SyncReviewLogRecord,
  SyncState,
} from './types';

export interface DeviceActionOptions {
  globalTime: number;
}

export class SimulatedDevice {
  public id: string;
  public clockSkewMs: number;
  public state: SyncState;
  public lastServerCursor?: SyncCursor;
  public lastUploadCursor?: SyncCursor;
  public isOffline: boolean = false;

  constructor(id: string, clockSkewMs: number = 0, initialGlobalTime: number = Date.now()) {
    this.id = id;
    this.clockSkewMs = clockSkewMs;
    const initialLocalTime = initialGlobalTime + clockSkewMs;
    this.state = createEmptyState(id, initialLocalTime);
  }

  public localTime(globalTime: number): number {
    return globalTime + this.clockSkewMs;
  }

  private advanceClock(globalTime: number): string {
    const t = this.localTime(globalTime);
    this.state.clock = tickHLC(this.state.clock, t);
    const hlcStr = formatHLC(this.state.clock);
    this.state.cursor = { hlc: hlcStr, wallTime: t };
    return hlcStr;
  }

  public createDeck(globalTime: number, deckId: string, name: string, folderId?: string): SyncDeckRecord {
    const hlc = this.advanceClock(globalTime);
    const deck: SyncDeckRecord = {
      id: deckId,
      updatedAt: hlc,
      deleted: false,
      name,
      nameUpdatedAt: hlc,
      folderId,
      folderIdUpdatedAt: hlc,
      settings: {
        newPerDay: 20,
        newPerDayUpdatedAt: hlc,
        reviewsPerDay: 50,
        reviewsPerDayUpdatedAt: hlc,
      },
    };
    this.state.decks.set(deckId, deck);
    return deck;
  }

  public createFolder(globalTime: number, folderId: string, name: string): SyncFolderRecord {
    const hlc = this.advanceClock(globalTime);
    const folder: SyncFolderRecord = {
      id: folderId,
      updatedAt: hlc,
      deleted: false,
      name,
      nameUpdatedAt: hlc,
    };
    this.state.folders.set(folderId, folder);
    return folder;
  }

  public createCard(
    globalTime: number,
    cardId: string,
    deckId: string,
    front: string,
    back: string,
  ): SyncCardRecord {
    const hlc = this.advanceClock(globalTime);
    const card: SyncCardRecord = {
      id: cardId,
      deckId,
      updatedAt: hlc,
      deleted: false,
      front,
      back,
      tags: [],
      contentUpdatedAt: hlc,
      starred: false,
      hidden: false,
      flagsUpdatedAt: hlc,
      reps: 0,
      interval: 0,
      easeFactor: 2.5,
      dueDate: new Date(this.localTime(globalTime)).toISOString().slice(0, 10),
      state: 'new',
      lapses: 0,
    };
    this.state.cards.set(cardId, card);
    return card;
  }

  public editCardContent(
    globalTime: number,
    cardId: string,
    front: string,
    back: string,
  ): SyncCardRecord | undefined {
    const card = this.state.cards.get(cardId);
    if (!card) return undefined;

    const hlc = this.advanceClock(globalTime);
    const updated: SyncCardRecord = {
      ...card,
      front,
      back,
      contentUpdatedAt: hlc,
      updatedAt: hlc,
    };
    this.state.cards.set(cardId, updated);
    return updated;
  }

  public toggleCardStar(globalTime: number, cardId: string): SyncCardRecord | undefined {
    const card = this.state.cards.get(cardId);
    if (!card) return undefined;

    const hlc = this.advanceClock(globalTime);
    const updated: SyncCardRecord = {
      ...card,
      starred: !card.starred,
      flagsUpdatedAt: hlc,
      updatedAt: hlc,
    };
    this.state.cards.set(cardId, updated);
    return updated;
  }

  public reviewCard(
    globalTime: number,
    cardId: string,
    rating: 1 | 2 | 3 | 4,
  ): SyncReviewLogRecord | undefined {
    const card = this.state.cards.get(cardId);
    if (!card) return undefined;

    const hlc = this.advanceClock(globalTime);
    const localNow = this.localTime(globalTime);
    const logId = `${cardId}-${localNow}-${this.id}-${Math.random().toString(16).slice(2, 6)}`;

    const log: SyncReviewLogRecord = {
      id: logId,
      cardId,
      reviewedAt: localNow,
      rating,
      interval: 1,
      easeFactor: 2.5,
      stateBefore: card.state,
      hlc,
    };

    this.state.reviewLogs.set(logId, log);

    // Apply changeset containing this log to self to update scheduling
    const cs: SyncChangeset = {
      schemaVersion: 1,
      clientCursor: { hlc, wallTime: localNow },
      folders: [],
      decks: [],
      cards: [],
      reviewLogs: [log],
    };
    const res = applyChangeset(this.state, cs, localNow);
    this.state = res.state;
    return log;
  }

  public deleteCard(globalTime: number, cardId: string): SyncCardRecord | undefined {
    const card = this.state.cards.get(cardId);
    if (!card) return undefined;

    const hlc = this.advanceClock(globalTime);
    const updated: SyncCardRecord = {
      ...card,
      deleted: true,
      deletedAt: hlc,
      updatedAt: hlc,
    };
    this.state.cards.set(cardId, updated);
    return updated;
  }

  public restoreCard(globalTime: number, cardId: string): SyncCardRecord | undefined {
    const card = this.state.cards.get(cardId);
    if (!card) return undefined;

    const hlc = this.advanceClock(globalTime);
    const updated: SyncCardRecord = {
      ...card,
      deleted: false,
      deletedAt: undefined,
      updatedAt: hlc,
    };
    this.state.cards.set(cardId, updated);
    return updated;
  }

  public moveDeck(globalTime: number, deckId: string, folderId: string): SyncDeckRecord | undefined {
    const deck = this.state.decks.get(deckId);
    if (!deck) return undefined;

    const hlc = this.advanceClock(globalTime);
    const updated: SyncDeckRecord = {
      ...deck,
      folderId,
      folderIdUpdatedAt: hlc,
      updatedAt: hlc,
    };
    this.state.decks.set(deckId, updated);
    return updated;
  }

  public deleteDeck(globalTime: number, deckId: string): SyncDeckRecord | undefined {
    const deck = this.state.decks.get(deckId);
    if (!deck) return undefined;

    const hlc = this.advanceClock(globalTime);
    const updated: SyncDeckRecord = {
      ...deck,
      deleted: true,
      deletedAt: hlc,
      updatedAt: hlc,
    };
    this.state.decks.set(deckId, updated);
    return updated;
  }
}

export interface NetworkFaults {
  dropUpload?: boolean;
  dropDownload?: boolean;
  duplicateUpload?: boolean;
  duplicateDownload?: boolean;
  partialUpload?: boolean;
  partialDownload?: boolean;
}

export class SimulatedCluster {
  public server: SyncState;
  public devices: Map<string, SimulatedDevice>;
  public globalTime: number;

  constructor(deviceIds: string[], initialGlobalTime: number = 1791800000000) {
    this.globalTime = initialGlobalTime;
    this.server = createEmptyState('server-0', initialGlobalTime);
    this.devices = new Map();

    for (const id of deviceIds) {
      // Initialize devices with varying clock skews up to ±24 hours
      this.devices.set(id, new SimulatedDevice(id, 0, initialGlobalTime));
    }
  }

  public setClockSkew(deviceId: string, skewMs: number): void {
    const dev = this.devices.get(deviceId);
    if (dev) {
      dev.clockSkewMs = skewMs;
    }
  }

  public setOffline(deviceId: string, isOffline: boolean): void {
    const dev = this.devices.get(deviceId);
    if (dev) {
      dev.isOffline = isOffline;
    }
  }

  private sliceChangeset(cs: SyncChangeset): SyncChangeset {
    // Splits changeset in half to simulate interrupted transmission
    return {
      ...cs,
      cards: cs.cards.slice(0, Math.ceil(cs.cards.length / 2)),
      reviewLogs: cs.reviewLogs.slice(0, Math.ceil(cs.reviewLogs.length / 2)),
    };
  }

  public syncDevice(deviceId: string, faults: NetworkFaults = {}): boolean {
    const dev = this.devices.get(deviceId);
    if (!dev || dev.isOffline) return false;

    const localTime = dev.localTime(this.globalTime);

    // Step 1: Device computes delta since last successful upload cursor
    let uploadCs = computeChangeset(dev.state, dev.lastUploadCursor);

    if (faults.partialUpload) {
      uploadCs = this.sliceChangeset(uploadCs);
    }

    if (faults.dropUpload) {
      return false; // Connection dropped before reaching server
    }

    // Server applies upload (possibly duplicated)
    const serverApply1 = applyChangeset(this.server, uploadCs, this.globalTime);
    this.server = serverApply1.state;
    if (faults.duplicateUpload) {
      const serverApply2 = applyChangeset(this.server, uploadCs, this.globalTime);
      this.server = serverApply2.state;
    }

    if (!faults.partialUpload) {
      dev.lastUploadCursor = { ...dev.state.cursor };
    }

    if (faults.dropDownload) {
      return false; // Server processed, but response dropped before reaching device
    }

    // Step 2: Server computes delta since device's last seen server cursor
    let downloadCs = computeChangeset(this.server, dev.lastServerCursor);

    if (faults.partialDownload) {
      downloadCs = this.sliceChangeset(downloadCs);
    }

    // Device applies download (possibly duplicated)
    const devApply1 = applyChangeset(dev.state, downloadCs, localTime);
    dev.state = devApply1.state;
    if (faults.duplicateDownload) {
      const devApply2 = applyChangeset(dev.state, downloadCs, localTime);
      dev.state = devApply2.state;
    }

    if (!faults.partialDownload) {
      // Device records server cursor high-water mark
      dev.lastServerCursor = { ...this.server.cursor };
    }

    return true;
  }

  /**
   * Performs full synchronization flush across all online devices until all replicas converge.
   */
  public flushAll(): void {
    // Set all devices online for convergence check
    for (const dev of this.devices.values()) {
      dev.isOffline = false;
    }

    // 2 complete rounds guarantees full information dissemination across all replicas
    for (let round = 0; round < 2; round++) {
      for (const devId of this.devices.keys()) {
        this.globalTime += 1000;
        this.syncDevice(devId, {});
      }
    }
  }

  /**
   * Helper to verify all devices match server state identically.
   */
  public verifyConvergence(): {
    converged: boolean;
    differences: string[];
  } {
    const differences: string[] = [];
    const serverCards = Array.from(this.server.cards.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const serverDecks = Array.from(this.server.decks.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const serverFolders = Array.from(this.server.folders.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const serverLogs = Array.from(this.server.reviewLogs.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );

    for (const dev of this.devices.values()) {
      const devCards = Array.from(dev.state.cards.values()).sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      const devDecks = Array.from(dev.state.decks.values()).sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      const devFolders = Array.from(dev.state.folders.values()).sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      const devLogs = Array.from(dev.state.reviewLogs.values()).sort((a, b) =>
        a.id.localeCompare(b.id),
      );

      if (devCards.length !== serverCards.length) {
        differences.push(
          `Device ${dev.id} card count ${devCards.length} !== server ${serverCards.length}`,
        );
      }
      if (devDecks.length !== serverDecks.length) {
        differences.push(
          `Device ${dev.id} deck count ${devDecks.length} !== server ${serverDecks.length}`,
        );
      }
      if (devFolders.length !== serverFolders.length) {
        differences.push(
          `Device ${dev.id} folder count ${devFolders.length} !== server ${serverFolders.length}`,
        );
      }
      if (devLogs.length !== serverLogs.length) {
        differences.push(
          `Device ${dev.id} log count ${devLogs.length} !== server ${serverLogs.length}`,
        );
      }

      for (let i = 0; i < Math.min(devCards.length, serverCards.length); i++) {
        const dc = devCards[i];
        const sc = serverCards[i];
        if (
          dc.id !== sc.id ||
          dc.front !== sc.front ||
          dc.back !== sc.back ||
          dc.deleted !== sc.deleted ||
          dc.reps !== sc.reps ||
          dc.interval !== sc.interval ||
          dc.easeFactor !== sc.easeFactor ||
          dc.state !== sc.state
        ) {
          differences.push(
            `Device ${dev.id} card ${dc.id} mismatch with server: state(${dc.state} vs ${sc.state}), reps(${dc.reps} vs ${sc.reps}), interval(${dc.interval} vs ${sc.interval}), ease(${dc.easeFactor} vs ${sc.easeFactor}), front("${dc.front}" vs "${sc.front}"), deleted(${dc.deleted} vs ${sc.deleted})`,
          );
        }
      }
    }

    return {
      converged: differences.length === 0,
      differences,
    };
  }
}
