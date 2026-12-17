import { openDatabaseAsync } from "expo-sqlite";
import { Paths } from "expo-file-system";
import { filename } from "./store";

// The old Android QuickSQLite adapter used Context.getFilesDir(), not SQLite's default subfolder.
// Use only our beta_* tables. Leave all existing data and auxiliary tables intact.
let handle;
export const db = {
  async init() {
    if (!handle) handle = await openDatabaseAsync(filename, {}, Paths.document.uri);
  },
  execute: (sql, params=[]) => handle.runAsync(sql, params),
  getAll: (sql,params=[]) => handle.getAllAsync(sql,params)
};
