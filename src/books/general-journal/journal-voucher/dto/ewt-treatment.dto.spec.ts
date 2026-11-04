import 'reflect-metadata';
import { validateSync } from 'class-validator';
import { AccountsPayableVoucherDetailsDto } from '../../../accounts-payable/accounts-payable-voucher/dto/accounts-payable-voucher-details.dto';
import { RequestForPaymentDetailDto } from '../../../cash-disbursement/request-for-payment/dto/request-for-payment-detail.dto';
import { CashVoucherDetailDto } from '../../../cash-disbursement/cash-voucher/dto/cash-voucher-detail.dto';
import { DisbursementVoucherDetailDto } from '../../../cash-disbursement/disbursement-voucher/dto/disbursement-voucher-detail.dto';
import { PettyCashVoucherDetailDto } from '../../../cash-disbursement/petty-cash-voucher/dto/petty-cash-voucher-detail.dto';
import { PettyCashReplenishmentDetailDto } from '../../../cash-disbursement/petty-cash-replenishment/dto/petty-cash-replenishment-detail.dto';
import { RevolvingFundDetailDto } from '../../../cash-disbursement/revolving-fund/dto/revolving-fund-detail.dto';
import { RevolvingFundReplenishmentDetailDto } from '../../../cash-disbursement/revolving-fund-replenishment/dto/revolving-fund-replenishment-detail.dto';
import { CreatePartyDto } from '../../../maintenance/party-maintenance/dto/create-party.dto';
import { JournalVoucherSourceDetailDto } from './create-journal-voucher.dto';

describe('EWT treatment contract', () => {
  const contracts = [
    { name: 'Accounts Payable Voucher', create: () => new AccountsPayableVoucherDetailsDto(), field: 'atcTreatment' },
    { name: 'Request for Payment', create: () => new RequestForPaymentDetailDto(), field: 'atcTreatment' },
    { name: 'Cash Voucher', create: () => new CashVoucherDetailDto(), field: 'atcTreatment' },
    { name: 'Disbursement Voucher', create: () => new DisbursementVoucherDetailDto(), field: 'atcTreatment' },
    { name: 'Petty Cash Voucher', create: () => new PettyCashVoucherDetailDto(), field: 'atcTreatment' },
    { name: 'Petty Cash Replenishment', create: () => new PettyCashReplenishmentDetailDto(), field: 'atcTreatment' },
    { name: 'Revolving Fund', create: () => new RevolvingFundDetailDto(), field: 'atcTreatment' },
    { name: 'Revolving Fund Replenishment', create: () => new RevolvingFundReplenishmentDetailDto(), field: 'atcTreatment' },
    { name: 'Journal Voucher', create: () => new JournalVoucherSourceDetailDto(), field: 'atcTreatment' },
    { name: 'Party defaults', create: () => new CreatePartyDto(), field: 'defaultTaxTreatment' },
  ];

  it.each(contracts)('$name accepts the exact treatment values and rejects unsupported values', ({ create, field }) => {
    for (const value of ['Inclusive', 'Gross Up', 'None', undefined]) {
      const dto = Object.assign(create(), { [field]: value });
      expect(validateSync(dto).filter((error) => error.property === field)).toEqual([]);
    }
    const dto = Object.assign(create(), { [field]: 'Unsupported treatment' });
    expect(validateSync(dto).find((error) => error.property === field)?.constraints).toHaveProperty('isIn');
  });
});
