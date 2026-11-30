import { finalizedMainnetRpc } from "./rings-receipt";
import { inspectWatchPageWith, listWatchRows, readFinalizedSlot, readRpcWatchItem, type Checkpoint, type SignatureRow } from "./privacy-watch-page";
export { initialCheckpoint, PAGE_SIZE, type Checkpoint, type WatchItem, type WatchView } from "./privacy-watch-page";

export function finalizedSlot() {
  return readFinalizedSlot(finalizedMainnetRpc);
}

export function readWatchItem(address: string, row: SignatureRow) {
  return readRpcWatchItem(finalizedMainnetRpc, address, row);
}

export function inspectWatchPage(address: string, point: Checkpoint,
  list = (target: string, cursor: Checkpoint) => listWatchRows(finalizedMainnetRpc, target, cursor),
  read = readWatchItem) {
  return inspectWatchPageWith(address, point, list, read);
}
