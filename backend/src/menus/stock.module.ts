import { Module } from '@nestjs/common';
import { DbModule } from '../db/db.module';
import { StockService } from './stock.service';

@Module({
  imports: [DbModule],
  providers: [StockService],
  exports: [StockService],
})
export class StockModule {}
