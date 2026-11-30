"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { browserWatchPage, browserWatchRetryDelay, browserWatchSlot } from "@/lib/privacy-watch-browser-rpc";
import {
  claimLocalPage, completeLocalPage, createLocalWatch, editLocalWatch, setLocalAlerts,
  validWatchAddress, type LocalWatch,
} from "@/lib/privacy-watch-local";

const channelName = "solshield:privacy-watch:local-v1";
const storageError = "Browser storage is unavailable. Allow site storage to keep a watch on this device.";
type Command = {action:"start"; address:string} | {action:"stop"} | {action:"alerts"; enabled:boolean};

export function useBrowserWatch(enabled: boolean) {
  const [watch,setWatch] = useState<LocalWatch|null>(null);
  const [ready,setReady] = useState(false), [busy,setBusy] = useState(false), [error,setError] = useState("");
  const channel = useRef<BroadcastChannel|null>(null);
  const wake = useRef<((abort?:boolean)=>void)|null>(null);
  const commandController = useRef<AbortController|null>(null);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false, running = false, again = false;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;
    function schedule(ms: number) {
      clearTimeout(timer);
      if (!disposed && !document.hidden) timer = setTimeout(poll, ms);
    }
    function refresh(cancel = false) {
      if (cancel) controller?.abort();
      if (running) again = true;
      else schedule(0);
    }
    async function poll() {
      if (disposed || document.hidden || running) return;
      running = true;
      const lease = crypto.randomUUID();
      controller = new AbortController();
      let next = 15_000;
      try {
        let value = await editLocalWatch(current => disposed || document.hidden ? current : claimLocalPage(current, lease, Date.now()));
        if (!disposed) { setWatch(value); setReady(true); }
        if (value?.lease === lease) {
          const owner = controller;
          try {
            if (disposed || document.hidden || owner.signal.aborted) throw new DOMException("Paused", "AbortError");
            const remaining = Math.max(1, Math.min(55_000, value.expires - Date.now()));
            const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(remaining)]);
            const page = await browserWatchPage(value.address, value.checkpoint, signal);
            value = await editLocalWatch(current => completeLocalPage(current, lease, page, Date.now()));
          } catch (reason) {
            value = await editLocalWatch(current => {
              if (!current || current.lease !== lease) return current;
              if (owner.signal.aborted || disposed || document.hidden) return {...current, lease:null, nextCheck:Date.now()};
              const failures = current.failures+1;
              return {...current, lease:null, failures, nextCheck:Date.now()+browserWatchRetryDelay(reason,failures),
                issue:"PublicNode is unavailable or rate-limited. Your saved activity is available here. Retrying automatically."};
            });
          }
          if (!disposed) setWatch(value);
        }
        if (value) next = Math.min(next, Math.max(1000, Math.min(value.nextCheck, value.expires) - Date.now()));
      } catch {
        if (!disposed) {setError(storageError);setReady(true);}
      } finally {
        controller = undefined;
        running = false;
        schedule(again ? 0 : next);
        again = false;
      }
    }
    const changed = () => refresh(true);
    const visibility = () => { if (document.hidden) { clearTimeout(timer); controller?.abort(); } else refresh(); };
    const updates = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
    if (updates) updates.onmessage = changed;
    channel.current = updates;
    wake.current = refresh;
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pageshow", visibility);
    schedule(0);
    return () => {
      disposed = true; clearTimeout(timer); controller?.abort(); commandController.current?.abort();
      commandController.current = null;
      updates?.close(); channel.current = null; wake.current = null;
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("pageshow",visibility);
    };
  },[enabled]);

  const perform = useCallback(async (command: Command) => {
    if (!enabled || commandController.current) return false;
    const owner = new AbortController();
    commandController.current = owner;
    const signal = AbortSignal.any([owner.signal, AbortSignal.timeout(18_000)]);
    setBusy(true); setError("");
    try {
      let value: LocalWatch | null;
      if (command.action === "start") {
        if (!validWatchAddress(command.address)) throw new Error("Enter a valid public Solana address.");
        const current = await editLocalWatch(row => row);
        if (current) throw new Error("There is already a watch in this browser. Stop it before starting another.");
        const slot = await browserWatchSlot(signal);
        if (signal.aborted) return false;
        const id = crypto.randomUUID();
        value = await editLocalWatch(row => row ?? createLocalWatch(id, command.address, slot, Date.now()));
        if (value?.id !== id) throw new Error("Another tab already started a watch. Its activity is shown here.");
      } else {
        if (!watch) return false;
        const expected = watch.id;
        const from = command.action === "alerts" && command.enabled ? await browserWatchSlot(signal) : null;
        if (signal.aborted) return false;
        value = await editLocalWatch(row => {
          if (!row || row.id !== expected) return row;
          return command.action === "stop" ? null : setLocalAlerts(row, from);
        });
      }
      if (!owner.signal.aborted) {
        setWatch(value); wake.current?.(command.action === "stop"); channel.current?.postMessage("changed");
      }
      return true;
    } catch (reason) {
      if (!owner.signal.aborted) {
        const message = reason instanceof Error ? reason.message : "PublicNode could not complete this request.";
        setError(reason instanceof DOMException && reason.name !== "TimeoutError" ? storageError : message);
        wake.current?.();
      }
      return false;
    } finally {
      if (commandController.current === owner) { commandController.current = null; setBusy(false); }
    }
  },[enabled, watch]);
  return {watch, ready, busy, error, perform};
}