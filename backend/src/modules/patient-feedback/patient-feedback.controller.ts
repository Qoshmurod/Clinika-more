import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { FeedbackQueryDto } from './dto/feedback.dto';
import { PatientFeedbackService } from './patient-feedback.service';

@ApiTags('Patient feedback')
@ApiBearerAuth()
@Permissions('FEEDBACK_VIEW')
@Controller('patient-feedback')
export class PatientFeedbackController {
  constructor(private readonly feedback: PatientFeedbackService) {}

  @Get()
  @ApiOperation({ summary: 'Ratings from the bot (default: last 30 days): rating, withComment=1, search' })
  findAll(@Query() query: FeedbackQueryDto) {
    return this.feedback.findAll(query);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Requests sent, answers, average, per-star counts' })
  summary(@Query() query: FeedbackQueryDto) {
    return this.feedback.summary(query);
  }
}
