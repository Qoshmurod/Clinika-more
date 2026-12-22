import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { dateInTz, dayRangeToUtc } from '../../common/utils/time.util';
import { SettingsService } from '../settings/settings.service';
import { FeedbackQueryDto } from './dto/feedback.dto';
import { PatientFeedback } from './entities/patient-feedback.entity';

export interface FeedbackView {
  id: string;
  rating: number;
  comment: string | null;
  resultTitle: string | null;
  labResultId: string | null;
  patient: { id: string; patientCode: string; firstName: string; lastName: string } | null;
  ratedAt: Date;
}

export interface FeedbackSummary {
  /** Rating requests sent in the period. */
  asked: number;
  rated: number;
  average: number | null;
  /** Count per star, index 0 = 1 star. */
  distribution: number[];
  withComment: number;
}

/** Patient ratings from the bot: list and summary (default: the last 30 days). */
@Injectable()
export class PatientFeedbackService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
  ) {}

  private async range(query: Pick<FeedbackQueryDto, 'dateFrom' | 'dateTo'>) {
    const tz = await this.settings.getTimezone();
    const to = query.dateTo ?? dateInTz(tz);
    const from = query.dateFrom ?? dateInTz(tz, new Date(Date.now() - 29 * 86_400_000));
    return dayRangeToUtc(tz, from, to);
  }

  async findAll(query: FeedbackQueryDto): Promise<Paginated<FeedbackView>> {
    const r = await this.range(query);
    const qb = this.dataSource
      .getRepository(PatientFeedback)
      .createQueryBuilder('f')
      .leftJoin('f.patient', 'p')
      .addSelect(['p.id', 'p.patientCode', 'p.firstName', 'p.lastName'])
      .where('f.rating IS NOT NULL AND f.ratedAt >= :from AND f.ratedAt < :to', { from: r.from, to: r.to });
    if (query.rating) qb.andWhere('f.rating = :rating', { rating: query.rating });
    if (query.withComment) qb.andWhere('f.comment IS NOT NULL');
    if (query.search) {
      qb.andWhere("(f.comment ILIKE :s ESCAPE '\\' OR f.resultTitle ILIKE :s ESCAPE '\\' OR p.patientCode ILIKE :s ESCAPE '\\' OR (p.lastName || ' ' || p.firstName) ILIKE :s ESCAPE '\\')", {
        s: `%${escapeLike(query.search)}%`,
      });
    }
    qb.orderBy('f.ratedAt', query.sortOrder).skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(
      rows.map((f) => ({
        id: f.id,
        rating: f.rating!,
        comment: f.comment,
        resultTitle: f.resultTitle,
        labResultId: f.labResultId,
        patient: f.patient ? { id: f.patient.id, patientCode: f.patient.patientCode, firstName: f.patient.firstName, lastName: f.patient.lastName } : null,
        ratedAt: f.ratedAt!,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async summary(query: Pick<FeedbackQueryDto, 'dateFrom' | 'dateTo'>): Promise<FeedbackSummary> {
    const r = await this.range(query);
    const [row] = await this.dataSource.query<{ asked: number; rated: number; average: string | null; with_comment: number; d: number[] }[]>(
      `SELECT (SELECT count(*)::int FROM patient_feedback WHERE asked_at >= $1 AND asked_at < $2) AS asked,
              count(*)::int AS rated, avg(rating) AS average, count(comment)::int AS with_comment,
              ARRAY[count(*) FILTER (WHERE rating = 1), count(*) FILTER (WHERE rating = 2), count(*) FILTER (WHERE rating = 3),
                    count(*) FILTER (WHERE rating = 4), count(*) FILTER (WHERE rating = 5)]::int[] AS d
         FROM patient_feedback WHERE rating IS NOT NULL AND rated_at >= $1 AND rated_at < $2`,
      [r.from, r.to],
    );
    return {
      asked: row.asked,
      rated: row.rated,
      average: row.average == null ? null : Math.round(Number(row.average) * 100) / 100,
      distribution: row.d.map(Number),
      withComment: row.with_comment,
    };
  }
}
