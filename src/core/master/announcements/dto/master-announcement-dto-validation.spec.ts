import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateMasterAnnouncementDto } from './create-master-announcement.dto';
import { UpdateMasterAnnouncementDto } from './update-master-announcement.dto';

describe('master announcement DTO validation', () => {
  const valid = { title: 'T', body: 'B', severity: 'INFO', companyScope: 'ALL', recipientScope: 'ALL_ACCOUNTS', expiresAt: '2026-12-01T00:00:00Z' };

  it('accepts a valid create payload', async () => {
    expect(await validate(plainToInstance(CreateMasterAnnouncementDto, valid))).toHaveLength(0);
  });

  it.each(['title', 'body'])('rejects a whitespace-only %s on create and update', async (field) => {
    const create = await validate(plainToInstance(CreateMasterAnnouncementDto, { ...valid, [field]: '   ' }));
    const update = await validate(plainToInstance(UpdateMasterAnnouncementDto, { [field]: '   ' }));

    expect(create.map((e) => e.property)).toContain(field);
    expect(update.map((e) => e.property)).toContain(field);
  });
});
