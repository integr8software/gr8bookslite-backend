import { PartialType } from '@nestjs/swagger';
import { CreatePettyCashCountSheetDto } from './create-petty-cash-count-sheet.dto';

export class UpdatePettyCashCountSheetDto extends PartialType(CreatePettyCashCountSheetDto) {}
