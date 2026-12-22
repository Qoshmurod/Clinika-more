import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ChildProcess, spawn } from 'child_process';
import { readdir, rename, stat } from 'fs/promises';
import { setPriority } from 'os';
import { join } from 'path';
import { Repository } from 'typeorm';
import { maxKbps, qualitiesFor, Quality, workOf } from './domain/video-ladder';
import { Article } from './entities/article.entity';
import { FFMPEG, probeVideo } from './video-probe';
import { legacyVideoPath, mkdirVideo, posterPath, removeQuietly, renditionPath, sourcePath, videoDir } from './website-media';

export type VideoStatus = 'processing' | 'ready' | 'failed';

/**
 * Turns an uploaded video into H.264 MP4 files in every quality up to the original and WEBSITE_VIDEO_MAX_QUALITY
 * (default 1440p → 1080p → … → 360p), so the
 * website can offer a quality menu and every browser can play it (iPhone HEVC included). One video at a time, at low
 * CPU priority, so the clinic app stays responsive; the queue survives restarts (status "processing" in the database).
 */
@Injectable()
export class VideoTranscoderService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('VideoTranscoder');
  private readonly queue: string[] = [];
  private running: { articleId: string; child: ChildProcess | null; cancelled: boolean } | null = null;

  constructor(@InjectRepository(Article) private readonly repo: Repository<Article>) {}

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    // Unfinished jobs from before a restart, and videos uploaded with the first (single-file) version
    const pending = await this.repo.find({ where: [{ videoStatus: 'processing' }], select: { id: true } });
    const legacy = await this.repo.createQueryBuilder('a').select('a.id').where('a.hasVideo = true AND a.videoStatus IS NULL').getMany();
    for (const a of legacy) {
      const old = legacyVideoPath(a.id);
      if (await stat(old).catch(() => null)) {
        await mkdirVideo(a.id);
        await rename(old, sourcePath(a.id, 'mp4'));
        await this.repo.update(a.id, { hasVideo: false, videoStatus: 'processing', videoProgress: 0 });
        pending.push(a);
      } else {
        await this.repo.update(a.id, { hasVideo: false });
      }
    }
    for (const a of pending) this.enqueue(a.id);
  }

  onModuleDestroy(): void {
    this.running?.child?.kill('SIGKILL');
  }

  enqueue(articleId: string): void {
    if (this.running?.articleId === articleId || this.queue.includes(articleId)) return;
    this.queue.push(articleId);
    void this.next();
  }

  /** Stops and forgets the job of this article (video replaced or deleted). */
  cancel(articleId: string): void {
    const i = this.queue.indexOf(articleId);
    if (i >= 0) this.queue.splice(i, 1);
    if (this.running?.articleId === articleId) {
      this.running.cancelled = true;
      this.running.child?.kill('SIGKILL');
    }
  }

  private async next(): Promise<void> {
    if (this.running) return;
    const articleId = this.queue.shift();
    if (!articleId) return;
    this.running = { articleId, child: null, cancelled: false };
    try {
      await this.process(articleId);
    } catch (e) {
      if (!this.running.cancelled) {
        this.logger.error(`Video ${articleId} failed: ${(e as Error).message}`);
        await this.repo.update(articleId, { hasVideo: false, videoStatus: 'failed', videoProgress: null }).catch(() => undefined);
        await this.cleanOutputs(articleId);
      }
    } finally {
      this.running = null;
      void this.next();
    }
  }

  private async findSource(articleId: string): Promise<string | null> {
    const names = await readdir(videoDir(articleId)).catch(() => [] as string[]);
    const name = names.find((n) => n.startsWith('source.'));
    return name ? join(videoDir(articleId), name) : null;
  }

  private async process(articleId: string): Promise<void> {
    const source = await this.findSource(articleId);
    if (!source) throw new Error('source file is missing');
    const info = await probeVideo(source);
    if (!info) throw new Error('not a readable video');
    const qualities = qualitiesFor(info.width, info.height);
    const total = qualities.reduce((sum, q) => sum + workOf(q), 0);
    let done = 0;
    const started = Date.now();
    await this.repo.update(articleId, { videoProgress: 0, videoWidth: info.width, videoHeight: info.height });

    await this.run(articleId, this.posterArgs(source, posterPath(articleId), info.duration), info.duration, () => undefined).catch(() => undefined);
    for (const q of qualities) {
      const out = renditionPath(articleId, q);
      let lastSaved = 0;
      await this.run(articleId, this.encodeArgs(source, `${out}.part`, q, info.hasAudio), info.duration, (fraction) => {
        const percent = Math.min(99, Math.floor(((done + workOf(q) * fraction) / total) * 100));
        if (percent >= lastSaved + 2) {
          lastSaved = percent;
          void this.repo.update(articleId, { videoProgress: percent }).catch(() => undefined);
        }
      });
      await rename(`${out}.part`, out);
      done += workOf(q);
    }
    if (this.running?.cancelled) return;
    await this.repo.update(articleId, { hasVideo: true, videoStatus: 'ready', videoProgress: 100, videoQualities: qualities });
    await removeQuietly(source);
    this.logger.log(`Video ${articleId} ready: ${qualities.join('p, ')}p in ${Math.round((Date.now() - started) / 1000)} s`);
  }

  private encodeArgs(input: string, output: string, q: Quality, hasAudio: boolean): string[] {
    const big = q >= 1440;
    return [
      // 2 decoder threads: a 4K source then needs ~465 MB instead of ~560 MB (measured), at the same speed
      '-hide_banner', '-nostdin', '-y', '-threads', '2', '-i', input,
      '-map', '0:v:0', ...(hasAudio ? ['-map', '0:a:0'] : []),
      // short side = q, keep the aspect ratio, even sizes (rotation from phones is applied before this)
      '-vf', `scale='if(gte(iw,ih),-2,${q})':'if(gte(iw,ih),${q},-2)':flags=lanczos,format=yuv420p`,
      '-fpsmax', '60',
      '-c:v', 'libx264', '-preset', big ? 'superfast' : 'veryfast', '-crf', big ? '22' : '23',
      '-maxrate', `${maxKbps(q)}k`, '-bufsize', `${maxKbps(q) * 2}k`, '-profile:v', 'high',
      '-x264-params', 'rc-lookahead=10', '-threads', '2',
      ...(hasAudio ? ['-c:a', 'aac', '-b:a', q >= 720 ? '128k' : '96k', '-ac', '2'] : []),
      '-movflags', '+faststart', '-f', 'mp4',
      '-progress', 'pipe:1', '-nostats', output,
    ];
  }

  private posterArgs(input: string, output: string, duration: number): string[] {
    return [
      '-hide_banner', '-nostdin', '-y', '-threads', '2', '-ss', String(Math.min(1, duration / 2)), '-i', input, '-frames:v', '1',
      '-vf', `scale='if(gte(iw,ih),-2,720)':'if(gte(iw,ih),720,-2)'`, '-q:v', '3', output,
    ];
  }

  /** Runs ffmpeg at low priority, reporting progress (0–1) from its -progress output. */
  private run(articleId: string, args: string[], duration: number, onProgress: (fraction: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(FFMPEG(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
      if (this.running?.articleId === articleId) this.running.child = child;
      try {
        if (child.pid) setPriority(child.pid, 15);
      } catch {
        /* not allowed in some containers: run at normal priority */
      }
      let tail = '';
      child.stderr.on('data', (d: Buffer) => (tail = (tail + d.toString()).slice(-2000)));
      child.stdout.on('data', (d: Buffer) => {
        const m = /out_time_us=(\d+)/.exec(d.toString());
        if (m) onProgress(Math.min(1, Number(m[1]) / 1e6 / duration));
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (this.running?.cancelled) return reject(new Error('cancelled'));
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with ${code}: ${tail.split('\n').filter(Boolean).slice(-2).join(' | ')}`));
      });
    });
  }

  private async cleanOutputs(articleId: string): Promise<void> {
    const names = await readdir(videoDir(articleId)).catch(() => [] as string[]);
    for (const n of names) await removeQuietly(join(videoDir(articleId), n));
  }
}
