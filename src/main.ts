import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { TimeoutInterceptor } from './timeout.interceptor';
import type { Express } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const timeout = configService.getOrThrow<number>('TIMEOUT');
  const port = configService.getOrThrow<number>('PORT');

  app.useGlobalInterceptors(new TimeoutInterceptor(timeout));
  (app.getHttpAdapter().getInstance() as Express).disable('x-powered-by');
  await app.listen(port);
}
bootstrap();
