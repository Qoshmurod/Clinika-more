import { execFile } from 'child_process';

export interface VideoInfo {
  duration: number;
  /** Size as shown (phone rotation applied). */
  width: number;
  height: number;
  hasAudio: boolean;
}

export const FFMPEG = (): string => process.env.FFMPEG_PATH || 'ffmpeg';
export const FFPROBE = (): string => process.env.FFPROBE_PATH || 'ffprobe';

interface ProbeStream {
  codec_type?: string;
  width?: number;
  height?: number;
  duration?: string;
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
}

/** Reads duration, displayed size and audio presence with ffprobe; null when the file is not a playable video. */
export function probeVideo(path: string): Promise<VideoInfo | null> {
  return new Promise((resolve) => {
    execFile(
      FFPROBE(),
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return resolve(null);
        try {
          const data = JSON.parse(stdout) as { streams?: ProbeStream[]; format?: { duration?: string } };
          const video = data.streams?.find((s) => s.codec_type === 'video' && s.width && s.height);
          if (!video?.width || !video.height) return resolve(null);
          const duration = Number(data.format?.duration ?? video.duration);
          if (!Number.isFinite(duration) || duration <= 0) return resolve(null);
          const rotation = Math.abs(Number(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0)) % 180;
          const [width, height] = rotation === 90 ? [video.height, video.width] : [video.width, video.height];
          resolve({ duration, width, height, hasAudio: !!data.streams?.some((s) => s.codec_type === 'audio') });
        } catch {
          resolve(null);
        }
      },
    );
  });
}
