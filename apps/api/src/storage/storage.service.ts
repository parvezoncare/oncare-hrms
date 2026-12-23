import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { uuidv7 } from "@peopleos/database";
import { ENV, type Env } from "../config/env";
import { repoRoot } from "../config/repo-root";

const KEY = /^[a-z0-9_-]{1,40}\/\d{4}\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/;

/**
 * Keeps uploaded files (selfies, employee documents) outside the database, in a private folder
 * that is never served directly: every download goes through an authorised API endpoint.
 * The same interface can later be backed by an S3-compatible bucket without touching callers.
 */
@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(@Inject(ENV) env: Env) {
    // <repo>/storage by default (git-ignored); production sets STORAGE_DIR to a persistent volume.
    this.root = path.resolve(env.STORAGE_DIR || path.join(repoRoot(__dirname), "storage"));
  }

  private resolve(key: string): string {
    if (!KEY.test(key)) throw new Error("Invalid storage key");
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Invalid storage key");
    return full;
  }

  /** Saves bytes and returns the key to store in the database. */
  async put(folder: string, extension: string, data: Buffer): Promise<string> {
    const key = `${folder}/${new Date().getUTCFullYear()}/${uuidv7()}.${extension}`;
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data, { flag: "wx", mode: 0o600 });
    return key;
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.resolve(key));
  }

  async remove(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }
}
