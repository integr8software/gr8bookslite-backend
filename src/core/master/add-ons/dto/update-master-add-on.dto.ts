import { PartialType } from '@nestjs/swagger';
import { CreateMasterAddOnDto } from './create-master-add-on.dto';

export class UpdateMasterAddOnDto extends PartialType(CreateMasterAddOnDto) {}
