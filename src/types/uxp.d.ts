declare module "uxp" {
  const versions: { readonly uxp: string; readonly plugin: string };
  const shell: { openExternal(url: string, developerText?: string): Promise<string> };

  namespace storage {
    const formats: { utf8: symbol; binary: symbol };

    interface Entry {
      readonly name: string;
      readonly nativePath: string;
      readonly isFile: boolean;
      readonly isFolder: boolean;
      delete(): Promise<void>;
      getMetadata(): Promise<{ size: number; dateModified: Date }>;
      moveTo(folder: Folder, options?: { overwrite?: boolean; newName?: string }): Promise<void>;
    }

    interface File extends Entry {
      read(options?: { format?: symbol }): Promise<string | ArrayBuffer>;
      write(data: string | ArrayBuffer, options?: { format?: symbol; append?: boolean }): Promise<number>;
    }

    interface Folder extends Entry {
      getEntries(): Promise<Entry[]>;
      getEntry(path: string): Promise<Entry>;
      createFile(name: string, options?: { overwrite?: boolean }): Promise<File>;
      createFolder(name: string): Promise<Folder>;
    }

    const localFileSystem: {
      getDataFolder(): Promise<Folder>;
      getPluginFolder(): Promise<Folder>;
      getEntryWithUrl(url: string): Promise<Entry>;
      getTemporaryFolder(): Promise<Folder>;
      getFileForOpening(options?: { types?: string[]; allowMultiple?: boolean }): Promise<File | File[] | null>;
      getFileForSaving(suggestedName: string, options?: { types?: string[] }): Promise<File | null>;
    };

    const secureStorage: {
      getItem(key: string): Promise<Uint8Array | null>;
      setItem(key: string, value: string): Promise<void>;
      removeItem(key: string): Promise<void>;
    };
  }

  const host: { name: string; version: string; uiLocale: string };

  const entrypoints: {
    setup(definition: { panels?: Record<string, { show?(): void; hide?(): void }> }): void;
  };
}
