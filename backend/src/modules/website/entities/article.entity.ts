import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import type { ArticleImage } from '../domain/article-images';
import { WebsiteLocale } from '../domain/website-locales';

/** A news item / article shown on the public website. One row = one language version. */
@Entity('website_articles')
@Index('idx_website_articles_public', ['locale', 'isPublished', 'publishedAt'])
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('uq_website_articles_slug', { unique: true })
  @Column({ length: 160 })
  slug: string;

  @Column({ type: 'varchar', length: 8 })
  locale: WebsiteLocale;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  excerpt: string | null;

  /** Plain text: blank line = new paragraph, "## " = heading, "- " = list item. */
  @Column({ type: 'text' })
  content: string;

  /** Cover image as a base64 data URL (same storage approach as the clinic logo). */
  @Column({ type: 'text', nullable: true, select: false })
  coverImage: string | null;

  @Column({ default: false })
  hasCover: boolean;

  @Column({ default: false })
  isPublished: boolean;

  /** Video ready to play (files on disk, see website-media.ts): up to 10 minutes, in qualities up to 4K. */
  @Column({ default: false })
  hasVideo: boolean;

  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  videoSize: number | null;

  /** Seconds. */
  @Column({ type: 'int', nullable: true })
  videoDuration: number | null;

  /** processing (being converted to qualities) → ready, or failed; null = no video. `hasVideo` is true only when ready. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  videoStatus: 'processing' | 'ready' | 'failed' | null;

  /** 0–100 while processing. */
  @Column({ type: 'int', nullable: true })
  videoProgress: number | null;

  /** Qualities made (short side in px: 2160, 1440, 1080, 720, 480, 360), best first. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  videoQualities: number[];

  /** Displayed size of the original (rotation applied). */
  @Column({ type: 'int', nullable: true })
  videoWidth: number | null;

  @Column({ type: 'int', nullable: true })
  videoHeight: number | null;

  /** Gallery, in the order shown; "[rasm 2]" in the text puts picture 2 at that place. Files: website-media.ts. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  images: ArticleImage[];

  /** Set per article in the staff app; when it passes the article disappears from the site and is deleted with cover and video. Null = no limit. */
  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: User | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
