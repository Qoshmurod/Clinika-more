import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { currentBranchId, runInBranch } from '../../common/branch-scope/branch-scope';
import { Branch } from './entities/branch.entity';

/** Another replica may have changed the list: it is re-read at least this often. */
const CACHE_MS = 15_000;

/** Read side of the branch list, cached because every request needs it. */
@Injectable()
export class BranchDirectory {
  private cache: { branches: Branch[]; readAt: number } | null = null;

  constructor(@InjectRepository(Branch) private readonly repo: Repository<Branch>) {}

  async all(): Promise<Branch[]> {
    if (!this.cache || Date.now() - this.cache.readAt > CACHE_MS) {
      this.cache = { branches: await this.repo.find({ order: { isMain: 'DESC', name: 'ASC' } }), readAt: Date.now() };
    }
    return this.cache.branches;
  }

  async active(): Promise<Branch[]> {
    return (await this.all()).filter((b) => b.isActive);
  }

  async byId(id: string | null): Promise<Branch | null> {
    return id ? ((await this.all()).find((b) => b.id === id) ?? null) : null;
  }

  /** Branch of a public queue screen: by code; without one only when there is nothing to choose from. */
  async forBoard(code: string | undefined): Promise<Branch | null> {
    const active = await this.active();
    if (code) return active.find((b) => b.code === code.toUpperCase()) ?? null;
    return active.length === 1 ? active[0] : null;
  }

  /** Name of the branch in scope — only when there are several, so single-clinic documents and messages stay as they were. */
  async currentName(): Promise<string | null> {
    const branch = await this.byId(currentBranchId());
    return branch && (await this.all()).length > 1 ? branch.name : null;
  }

  /** Where to come, for messages to patients: name and address. Null while the clinic has one branch. */
  async placeOf(id: string): Promise<string | null> {
    const branch = await this.byId(id);
    if (!branch || (await this.all()).length === 1) return null;
    return [branch.name, branch.address].filter(Boolean).join(', ');
  }

  changed(): void {
    this.cache = null;
  }

  /** Background jobs: one run per open branch, each seeing only its own data. One failure does not stop the others. */
  async forEachActive<T>(job: (branch: Branch) => Promise<T>): Promise<T[]> {
    const results: T[] = [];
    const errors: string[] = [];
    for (const branch of await this.active()) {
      try {
        results.push(await runInBranch(branch.id, () => job(branch)));
      } catch (e) {
        errors.push(`${branch.code}: ${(e as Error).message}`);
      }
    }
    if (errors.length) throw new Error(errors.join('; '));
    return results;
  }
}
