import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemSetting } from '../settings/entities/system-setting.entity';
import { ArticlesController } from './articles.controller';
import { ArticlesService } from './articles.service';
import { Article } from './entities/article.entity';
import { SiteContentService } from './site-content.service';
import { VideoTranscoderService } from './video-transcoder.service';
import { WebsiteCleanupService } from './website-cleanup.service';
import { WebsiteController } from './website.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Article, SystemSetting])],
  controllers: [ArticlesController, WebsiteController],
  providers: [ArticlesService, SiteContentService, WebsiteCleanupService, VideoTranscoderService],
})
export class WebsiteModule {}
