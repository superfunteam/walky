import type { Config, Context } from '@netlify/functions';
import { createApi } from '../../server/api';
import { blobStore } from '../../server/store';
export default (request: Request, context: Context) =>
  createApi(
    blobStore(context.deploy.context),
    process.env,
    context.ip,
  )(request);
export const config: Config = { path: '/api/*' };
