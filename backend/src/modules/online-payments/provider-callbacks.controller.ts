import { Body, Controller, Headers, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { SystemScope } from '../../common/branch-scope/branch.decorators';
import { Public } from '../../common/decorators/public.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { RequestMeta } from '../../common/types/auth.types';
import { ClickService } from './click.service';
import { PaymeService } from './payme.service';

/**
 * Called by the providers' servers. No login: Payme signs in with its key, Click signs every request. Replies are the
 * providers' own formats, so they are written with `@Res()` and skip the `{ success, data }` envelope.
 */
@ApiTags('Payment providers (callbacks)')
@Public()
@Throttle({ default: { limit: 1200, ttl: 60_000 } })
@SystemScope()
@Controller('pay')
export class ProviderCallbacksController {
  constructor(
    private readonly payme: PaymeService,
    private readonly click: ClickService,
  ) {}

  @Post('payme')
  @ApiOperation({ summary: 'Payme Business Merchant API endpoint (JSON-RPC)' })
  async paymeRpc(@Headers('authorization') authorization: string | undefined, @Body() body: unknown, @ReqMeta() meta: RequestMeta, @Res() res: Response): Promise<void> {
    res.status(200).json(await this.payme.handle(authorization, body, meta));
  }

  @Post('click/prepare')
  @ApiOperation({ summary: 'Click SHOP-API: Prepare URL' })
  async clickPrepare(@Body() body: unknown, @ReqMeta() meta: RequestMeta, @Res() res: Response): Promise<void> {
    res.status(200).json(await this.click.handle('prepare', body, meta));
  }

  @Post('click/complete')
  @ApiOperation({ summary: 'Click SHOP-API: Complete URL' })
  async clickComplete(@Body() body: unknown, @ReqMeta() meta: RequestMeta, @Res() res: Response): Promise<void> {
    res.status(200).json(await this.click.handle('complete', body, meta));
  }
}
