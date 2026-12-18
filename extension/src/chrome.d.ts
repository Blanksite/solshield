declare namespace chrome {
  namespace runtime {
    const id: string;
    interface MessageSender {
      id?: string;
      tab?: { id?: number; url?: string };
      url?: string;
      origin?: string;
      documentId?: string;
    }
    const onMessage: {
      addListener(
        callback: (
          message: unknown,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
    };
    function getURL(path: string): string;
    function getManifest(): { version: string; name: string };
    const lastError: { message?: string } | undefined;
    function openOptionsPage(): Promise<void>;
    function sendMessage<T = unknown>(message: unknown): Promise<T>;
  }

  namespace storage {
    interface StorageChange {
      oldValue?: unknown;
      newValue?: unknown;
    }
    const local: {
      get<T = Record<string, unknown>>(
        keys?: string | string[] | Record<string, unknown> | null
      ): Promise<T>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    };
    const session: typeof local;
    const onChanged: {
      addListener(
        callback: (
          changes: Record<string, StorageChange>,
          areaName: string
        ) => void
      ): void;
    };
  }

  namespace windows {
    function create(options: {
      url: string;
      type: "popup";
      focused: boolean;
      width: number;
      height: number;
    }): Promise<{ id?: number } | undefined>;
    function remove(windowId: number): Promise<void>;
    const onRemoved: {
      addListener(callback: (windowId: number) => void): void;
      removeListener(callback: (windowId: number) => void): void;
    };
  }

  namespace tabs {
    const onRemoved: {
      addListener(callback: (tabId: number) => void): void;
    };
    interface Tab {
      id?: number;
      url?: string;
      title?: string;
      active?: boolean;
    }
    function query(queryInfo: {
      active?: boolean;
      currentWindow?: boolean;
    }): Promise<Tab[]>;
  }
}

declare module "*.png" {
  const src: string;
  export default src;
}
