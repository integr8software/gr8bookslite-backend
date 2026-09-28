import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRevolvingFundDto } from './create-revolving-fund.dto';

describe('RevolvingFundDetailDto', () => {
  it('accepts VAT type and EWT code in nested details with whitelist validation', async () => {
    const dto = plainToInstance(CreateRevolvingFundDto, {
      documentDate: '2026-09-28',
      details: [{ vatTypeId: 1, vatType: 'INPUT VAT', ewtId: 2, ewtCode: 'WC100' }],
    });

    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });

    expect(errors).toEqual([]);
  });
});
