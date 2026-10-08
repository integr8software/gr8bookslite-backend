import { PartialType } from '@nestjs/swagger';
import { CreateCountSheetDto } from './create-count-sheet.dto';

export class UpdateCountSheetDto extends PartialType(CreateCountSheetDto) {}
